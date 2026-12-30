import { eq } from "drizzle-orm";
import * as schema from "@/db/schema";
import { createOrder } from "@/server/orders";
import { takeReceipt, type ReceiptFile } from "@/server/payments";
import type { Telegram } from "@/server/telegram-config";
import { saveCustomer } from "@/server/telegram-customers";
import { FAKE_TOKEN } from "../scripts/fake-telegram";
import { addVariant, NOW, only, orderInput } from "./fixtures";
import type { TestDb } from "./test-db";

export const AZIZA = { id: 777, first_name: "Aziza", username: "aziza" };
export const BOBUR = { id: 888, first_name: "Bobur" };

const MINUTE = 60_000;
export const after = (minutes: number) =>
  new Date(NOW.getTime() + minutes * MINUTE);

/** A bot with a card and no group. Nothing here calls it. */
export const TELEGRAM: Telegram = {
  token: FAKE_TOKEN,
  adminChatId: null,
  appUrl: "https://shop.test",
  apiRoot: "http://127.0.0.1:1",
  card: { number: "8600123412341234", holder: "NAMUNA EGASI" },
};

/** An order made inside Telegram. */
export async function placeFrom(
  db: TestDb,
  user: typeof AZIZA | typeof BOBUR = AZIZA,
  telegram: Telegram | null = TELEGRAM,
  overrides: object = {},
) {
  const variant = await addVariant(db);
  const input = orderInput(variant.id, overrides);
  const customerId = await saveCustomer(db, user);
  const result = await createOrder(
    db,
    input,
    { source: "mini_app", customerId },
    NOW,
    telegram,
  );
  if (!result.ok) throw new Error(result.error.code);
  const order = only(
    await db
      .select()
      .from(schema.orders)
      .where(eq(schema.orders.publicToken, result.value.publicToken)),
  );
  return { ...order, variantId: variant.id, input };
}

let files = 0;
export const receiptFile = (
  overrides: Partial<ReceiptFile> = {},
): ReceiptFile => ({
  kind: "photo",
  isDocument: false,
  fileId: `file-${++files}`,
  fileUniqueId: `unique-${files}`,
  fileSize: 1000,
  ...overrides,
});

/** Sends a receipt that has to be taken, and returns its row. */
export async function sendReceipt(
  db: TestDb,
  orderId: number,
  {
    user = AZIZA,
    file = receiptFile(),
    now = NOW,
    telegram = TELEGRAM,
  }: {
    user?: { id: number };
    file?: ReceiptFile;
    now?: Date;
    telegram?: Telegram;
  } = {},
) {
  const result = await takeReceipt(
    db,
    { orderId, telegramId: user.id, file },
    now,
    telegram,
  );
  if (!result.ok) throw new Error(result.error.code);
  return only(
    await db
      .select()
      .from(schema.receipts)
      .where(eq(schema.receipts.fileId, file.fileId)),
  );
}

export async function paymentOf(db: TestDb, orderId: number) {
  return only(
    await db
      .select()
      .from(schema.payments)
      .where(eq(schema.payments.orderId, orderId)),
  );
}

export async function orderOf(db: TestDb, orderId: number) {
  return only(
    await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)),
  );
}

export const receiptsOf = (db: TestDb, orderId: number) =>
  db
    .select()
    .from(schema.receipts)
    .where(eq(schema.receipts.orderId, orderId))
    .orderBy(schema.receipts.id);
