import { and, asc, desc, eq, inArray, ne } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Db } from "@/db/client";
import { admins, orders, receipts } from "@/db/schema";
import { messages } from "@/messages";
import type { AdminReceipt } from "./admin-types";

// What admins see about receipts. `payments.ts` takes them in and decides.

/** Newest first, by order. */
export async function receiptsByOrder(
  db: Db,
  orderIds: number[],
): Promise<Map<number, AdminReceipt[]>> {
  const found = new Map<number, AdminReceipt[]>();
  if (orderIds.length === 0) return found;
  const rows = await db
    .select({
      id: receipts.id,
      orderId: receipts.orderId,
      kind: receipts.kind,
      sentAt: receipts.createdAt,
      state: receipts.state,
      decidedBy: admins.name,
      decidedAt: receipts.decidedAt,
      rejectReason: receipts.rejectReason,
    })
    .from(receipts)
    .leftJoin(admins, eq(admins.id, receipts.decidedByAdminId))
    .where(inArray(receipts.orderId, orderIds))
    .orderBy(desc(receipts.id));
  const sent = await alsoSentFor(
    db,
    rows.map((row) => row.id),
  );
  const { receiptReplaced, receiptOrderCancelled } = messages.telegram.bot;
  for (const { orderId, state, ...row } of rows) {
    const receipt: AdminReceipt = {
      ...row,
      // Two ways to be over without a decision on the receipt itself.
      state:
        state === "replaced" || state === "order_cancelled"
          ? "rejected"
          : state,
      rejectReason:
        state === "replaced"
          ? receiptReplaced
          : state === "order_cancelled"
            ? receiptOrderCancelled
            : row.rejectReason,
      alsoSentFor: sent.get(row.id) ?? [],
    };
    found.set(orderId, [...(found.get(orderId) ?? []), receipt]);
  }
  return found;
}

/** Numbers of the other orders that got the very same file, by receipt. */
export async function alsoSentFor(
  db: Db,
  receiptIds: number[],
): Promise<Map<number, number[]>> {
  const found = new Map<number, number[]>();
  if (receiptIds.length === 0) return found;
  const other = alias(receipts, "other");
  const rows = await db
    .selectDistinct({ id: receipts.id, orderNumber: orders.orderNumber })
    .from(receipts)
    .innerJoin(
      other,
      and(
        eq(other.fileUniqueId, receipts.fileUniqueId),
        ne(other.orderId, receipts.orderId),
      ),
    )
    .innerJoin(orders, eq(orders.id, other.orderId))
    .where(inArray(receipts.id, receiptIds))
    .orderBy(asc(orders.orderNumber));
  for (const { id, orderNumber } of rows) {
    found.set(id, [...(found.get(id) ?? []), orderNumber]);
  }
  return found;
}
