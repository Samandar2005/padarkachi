import { eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { orders, receipts } from "@/db/schema";
import { isId } from "./input";
import { fail, ok, type Result } from "./result";
import { logTelegramError, telegramApi } from "./telegram-api";
import { getTelegram, type Telegram } from "./telegram-config";
import { MAX_RECEIPT_BYTES } from "./telegram-receipt";

/** For the whole file, over a slow line too. */
const TIMEOUT = 60 * 1000;
/** Enough for every signature below. */
const HEAD_BYTES = 16;

export type OpenedReceipt = {
  type: string;
  /** "chek-1002.pdf" */
  name: string;
  body: ReadableStream<Uint8Array>;
};

/**
 * Fetches the file from Telegram. Its address holds the bot token, so it goes
 * neither to the browser nor to the log.
 */
export async function openReceipt(
  db: Db,
  receiptId: number,
  telegram = getTelegram(),
): Promise<
  Result<OpenedReceipt, { code: "receipt_not_found" | "receipt_unavailable" }>
> {
  if (!isId(receiptId)) return fail({ code: "receipt_not_found" });
  const [receipt] = await db
    .select({ fileId: receipts.fileId, orderNumber: orders.orderNumber })
    .from(receipts)
    .innerJoin(orders, eq(orders.id, receipts.orderId))
    .where(eq(receipts.id, receiptId));
  if (!receipt) return fail({ code: "receipt_not_found" });
  if (!telegram) return fail({ code: "receipt_unavailable" });

  try {
    const file = await download(telegram, receipt.fileId);
    const { type, extension } = file;
    const name = `chek-${receipt.orderNumber}.${extension}`;
    return ok({ type, name, body: file.body });
  } catch (error) {
    logTelegramError(`receipt ${receiptId}`, error);
    return fail({ code: "receipt_unavailable" });
  }
}

async function download(telegram: Telegram, fileId: string) {
  const { file_path: path, file_size: size = 0 } =
    await telegramApi(telegram).getFile(fileId);
  if (!path || size > MAX_RECEIPT_BYTES) throw new Error("No usable file");
  const root = telegram.apiRoot ?? "https://api.telegram.org";
  const response = await fetch(`${root}/file/bot${telegram.token}/${path}`, {
    redirect: "error",
    signal: AbortSignal.timeout(TIMEOUT),
  });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new Error("No file");
  }

  const reader = response.body.getReader();
  try {
    const first: Uint8Array[] = [];
    let read = 0;
    while (read < HEAD_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      first.push(value);
      read += value.byteLength;
    }
    const kind = fileKind(Buffer.concat(first));
    if (!kind) throw new Error("Not a picture or a PDF");
    return { ...kind, body: rest(first, reader) };
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  }
}

/** What has been read already, then the rest, up to the limit. */
function rest(
  first: Uint8Array[],
  reader: ReadableStreamDefaultReader<Uint8Array>,
): ReadableStream<Uint8Array> {
  let sent = 0;
  return new ReadableStream({
    async pull(controller) {
      try {
        const early = first.shift();
        const { done, value } = early
          ? { done: false, value: early }
          : await reader.read();
        if (done || !value) {
          controller.close();
          return;
        }
        sent += value.byteLength;
        if (sent > MAX_RECEIPT_BYTES) throw new Error("Too large");
        controller.enqueue(value);
      } catch (error) {
        // Never passed on: it can hold the address.
        logTelegramError("receipt file", error);
        controller.error(new Error("The receipt was cut off"));
        await reader.cancel().catch(() => {});
      }
    },
    cancel: () => reader.cancel().catch(() => {}),
  });
}

/** By the first bytes, whatever the sender's app has called it. */
export function fileKind(
  head: Buffer,
): { type: string; extension: string } | null {
  const has = (offset: number, text: string) =>
    head.subarray(offset, offset + text.length).toString("latin1") === text;
  if (has(0, "\xff\xd8\xff")) return { type: "image/jpeg", extension: "jpg" };
  if (has(0, "\x89PNG\r\n\x1a\n")) {
    return { type: "image/png", extension: "png" };
  }
  if (has(0, "RIFF") && has(8, "WEBP")) {
    return { type: "image/webp", extension: "webp" };
  }
  if (has(4, "ftyphei") || has(4, "ftyphev") || has(4, "ftypmif1")) {
    return { type: "image/heic", extension: "heic" };
  }
  if (has(0, "%PDF-")) return { type: "application/pdf", extension: "pdf" };
  return null;
}
