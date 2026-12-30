import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import {
  orderItems,
  orders,
  orderStatusHistory,
  payments,
  productVariants,
  receipts,
} from "@/db/schema";
import type { OrderStatus } from "./orders";
import type { Telegram } from "./telegram-config";
import { queueMessages, type CustomerKind } from "./telegram-outbox";

const MESSAGE: Record<OrderStatus, CustomerKind> = {
  new: "order_created",
  confirmed: "order_confirmed",
  on_the_way: "order_on_the_way",
  delivered: "order_delivered",
  cancelled: "order_cancelled",
};

/**
 * Gives an order its next status, with everything that belongs to it. The
 * caller has checked that the step is allowed and holds the lock of the order
 * row; the payment, the receipts and the variants are locked here, in this
 * order.
 */
export async function moveOrder(
  tx: Db,
  order: { id: number; status: OrderStatus; customerId: number | null },
  to: OrderStatus,
  /** `adminId` is null for the server itself. */
  { adminId, cancelReason = null }: { adminId: number | null; cancelReason?: string | null },
  now: Date,
  telegram: Telegram | null,
): Promise<void> {
  await tx
    .update(orders)
    .set({ status: to, cancelReason })
    .where(eq(orders.id, order.id));
  await tx.insert(orderStatusHistory).values({
    orderId: order.id,
    fromStatus: order.status,
    toStatus: to,
    changedByAdminId: adminId,
  });
  if (to === "cancelled") {
    await stopPayment(tx, order.id, adminId, now);
    await returnStock(tx, order.id);
  }
  await queueMessages(
    tx,
    telegram,
    { orderId: order.id, customerId: order.customerId, customer: MESSAGE[to] },
    now,
  );
}

/**
 * The shop owes the customer what has been paid. A receipt that nobody has
 * looked at counts too: the money has most likely come.
 */
async function stopPayment(
  tx: Db,
  orderId: number,
  adminId: number | null,
  now: Date,
) {
  await tx
    .update(payments)
    .set({ status: "refund_due" })
    .where(
      and(
        eq(payments.orderId, orderId),
        inArray(payments.status, ["waiting_approval", "paid"]),
      ),
    );
  await tx
    .update(receipts)
    .set({ state: "order_cancelled", decidedAt: now, decidedByAdminId: adminId })
    .where(and(eq(receipts.orderId, orderId), eq(receipts.state, "waiting")));
}

async function returnStock(tx: Db, orderId: number) {
  const items = await tx
    .select({
      variantId: orderItems.variantId,
      quantity: orderItems.quantity,
    })
    .from(orderItems)
    .where(eq(orderItems.orderId, orderId))
    // The same lock order as in `priceItems`.
    .orderBy(asc(orderItems.variantId));
  for (const { variantId, quantity } of items) {
    // Null when the product has been deleted since.
    if (variantId === null) continue;
    await tx
      .update(productVariants)
      .set({ stock: sql`${productVariants.stock} + ${quantity}` })
      .where(eq(productVariants.id, variantId));
  }
}
