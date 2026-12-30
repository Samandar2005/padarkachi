import type { ReceiptFile } from "./payments";

/** Telegram gives a bot nothing larger, see `getFile`. */
export const MAX_RECEIPT_BYTES = 20 * 1024 * 1024;

const PICTURES = /^image\/(?:jpeg|png|webp|heic|heif)$/;

/** The parts of a message that can hold a receipt. */
type Attachments = {
  photo?: { file_id: string; file_unique_id: string; file_size?: number }[];
  document?: {
    file_id: string;
    file_unique_id: string;
    file_size?: number;
    mime_type?: string;
  };
};

/**
 * The picture or PDF in a message, or null. The type is only what the sender's
 * app says; what the file really is gets checked before anybody is shown it.
 */
export function readReceiptFile({
  photo,
  document,
}: Attachments): ReceiptFile | null {
  // The last size is the largest.
  const file = photo?.at(-1) ?? document;
  if (!file || (file.file_size ?? 0) > MAX_RECEIPT_BYTES) return null;
  const type = document?.mime_type?.toLowerCase() ?? "";
  const isPdf = !photo && type === "application/pdf";
  if (!photo && !isPdf && !PICTURES.test(type)) return null;
  return {
    kind: isPdf ? "pdf" : "photo",
    isDocument: !photo,
    fileId: file.file_id,
    fileUniqueId: file.file_unique_id,
    fileSize: file.file_size ?? null,
  };
}
