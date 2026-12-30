import { createHash } from "node:crypto";
import { and, asc, count, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import {
  orderItems,
  orders,
  orderSource,
  orderStatus,
  orderStatusHistory,
  payments,
  productVariants,
  storeSettings,
} from "@/db/schema";
import { MAX_CARD_TEXT } from "@/lib/cart-limits";
import { cartItems, priceItems, type LineProblem } from "./cart";
import {
  invalidInput,
  optionalText,
  phone,
  singleLine,
  type InvalidInput,
} from "./input";
import { checkPickup, type PickupProblem } from "./pickup";
import { fail, ok, type Result } from "./result";
import { getTelegram } from "./telegram-config";
import { queueMessages } from "./telegram-outbox";

export type OrderStatus = (typeof orderStatus.enumValues)[number];

const MAX_NEW_ORDERS_PER_PHONE = 3;

const orderInput = z.object({
  // Lower case, so that one key always takes the same lock.
  idempotencyKey: z.uuid().transform((value) => value.toLowerCase()),
  name: singleLine(2, 60),
  phone,
  pickupAt: z.iso
    .datetime({ offset: true })
    .transform((value) => new Date(value)),
  note: optionalText(500),
  cardText: optionalText(MAX_CARD_TEXT),
  items: cartItems,
  /** The total the customer saw. */
  total: z.int().min(0),
});

/** Set by server code that knows the caller, never copied from a request. */
export type OrderOrigin = {
  source: (typeof orderSource.enumValues)[number];
  /** Null for a guest. */
  customerId: number | null;
};

export type CreatedOrder = {
  orderNumber: number;
  publicToken: string;
  total: number;
  /** True when this submit repeats one that already created the order. */
  repeated: boolean;
};

export type CreateOrderError =
  | InvalidInput
  | PickupProblem
  | { code: "idempotency_key_reused" }
  | { code: "too_many_new_orders" }
  | {
      code: "items_unavailable";
      lines: { variantId: number; problem: LineProblem }[];
    }
  | { code: "total_changed"; total: number };

/** Held until the transaction ends. */
async function lockName(tx: Db, name: string) {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${name}, 0))`,
  );
}

/**
 * Creates the order and takes its items out of stock, all or nothing.
 *
 * Locks are taken in a fixed order: submit key, phone, then variants by id.
 */
export async function createOrder(
  db: Db,
  input: unknown,
  { source, customerId }: OrderOrigin,
  now = new Date(),
  telegram = getTelegram(),
): Promise<Result<CreatedOrder, CreateOrderError>> {
  const parsed = orderInput.safeParse(input);
  if (!parsed.success) return fail(invalidInput(parsed.error));
  const { idempotencyKey, items, total: shownTotal, ...details } = parsed.data;

  const requestHash = createHash("sha256")
    .update(
      JSON.stringify([
        source,
        customerId,
        details.name,
        details.phone,
        details.pickupAt.toISOString(),
        details.note,
        details.cardText,
        shownTotal,
        items.map(({ variantId, quantity }) => [variantId, quantity]),
      ]),
    )
    .digest("hex");

  return db.transaction(async (tx) => {
    // A parallel submit with the same key waits here, then finds the order.
    await lockName(tx, `order-key:${idempotencyKey}`);
    const [existing] = await tx
      .select({
        orderNumber: orders.orderNumber,
        publicToken: orders.publicToken,
        total: orders.total,
        requestHash: orders.requestHash,
      })
      .from(orders)
      .where(eq(orders.idempotencyKey, idempotencyKey));
    // This comes before all other checks: a repeat gets its order even if the
    // price or the stock has changed since.
    if (existing) {
      const { requestHash: originalHash, ...order } = existing;
      return originalHash === requestHash
        ? ok({ ...order, repeated: true })
        : fail({ code: "idempotency_key_reused" });
    }

    const [shop] = await tx
      .select({
        workingHours: storeSettings.workingHours,
        timezone: storeSettings.timezone,
      })
      .from(storeSettings);
    if (!shop) throw new Error("store_settings has no row");
    const pickupProblem = checkPickup(details.pickupAt, now, shop);
    if (pickupProblem) return fail(pickupProblem);

    // Parallel orders from one phone are counted one after another.
    await lockName(tx, `order-phone:${details.phone}`);
    const [waiting] = await tx
      .select({ orders: count() })
      .from(orders)
      .where(and(eq(orders.phone, details.phone), eq(orders.status, "new")));
    if (!waiting || waiting.orders >= MAX_NEW_ORDERS_PER_PHONE) {
      return fail({ code: "too_many_new_orders" });
    }

    const { lines, total } = await priceItems(tx, items, { lock: true });
    const problems: { variantId: number; problem: LineProblem }[] = [];
    const orderLines = [];
    for (const line of lines) {
      if (line.problem === null) {
        orderLines.push(line);
      } else {
        problems.push({ variantId: line.variantId, problem: line.problem });
      }
    }
    if (problems.length > 0) {
      return fail({ code: "items_unavailable", lines: problems });
    }
    if (total !== shownTotal) return fail({ code: "total_changed", total });

    for (const { variantId, quantity } of orderLines) {
      await tx
        .update(productVariants)
        .set({ stock: sql`${productVariants.stock} - ${quantity}` })
        .where(eq(productVariants.id, variantId));
    }

    const [order] = await tx
      .insert(orders)
      .values({
        source,
        customerId,
        customerName: details.name,
        phone: details.phone,
        pickupAt: details.pickupAt,
        note: details.note,
        cardText: details.cardText,
        total,
        idempotencyKey,
        requestHash,
      })
      .returning({
        id: orders.id,
        orderNumber: orders.orderNumber,
        publicToken: orders.publicToken,
      });
    if (!order) throw new Error("The order was not inserted");

    await tx.insert(orderItems).values(
      orderLines.map((line) => ({
        orderId: order.id,
        variantId: line.variantId,
        productName: line.productName,
        variantLabel: line.variantLabel,
        unitPrice: line.unitPrice,
        quantity: line.quantity,
      })),
    );
    await tx
      .insert(orderStatusHistory)
      .values({ orderId: order.id, toStatus: "new" });
    await queueMessages(
      tx,
      telegram,
      { id: order.id, status: "new", customerId },
      now,
    );

    return ok({
      orderNumber: order.orderNumber,
      publicToken: order.publicToken,
      total,
      repeated: false,
    });
  });
}

export type PublicOrder = {
  orderNumber: number;
  status: OrderStatus;
  pickupAt: Date;
  total: number;
  items: {
    productName: string;
    variantLabel: string;
    unitPrice: number;
    quantity: number;
  }[];
  shop: { phone: string | null };
  /** Whether messages about it go to a Telegram account, not to which one. */
  telegram: boolean;
};

/**
 * What anyone holding the order link may see. Customer details, internal ids
 * and the admin's cancel reason stay out. Null for an unknown or broken token.
 */
export async function getPublicOrder(
  db: Db,
  publicToken: string,
): Promise<PublicOrder | null> {
  if (!z.uuid().safeParse(publicToken).success) return null;

  const [row] = await db
    .select({
      id: orders.id,
      orderNumber: orders.orderNumber,
      status: orders.status,
      pickupAt: orders.pickupAt,
      total: orders.total,
      shop: { phone: storeSettings.phone },
      telegram: sql<boolean>`${orders.customerId} is not null`,
    })
    .from(orders)
    // The settings table always has exactly one row.
    .innerJoin(storeSettings, sql`true`)
    .where(eq(orders.publicToken, publicToken));
  if (!row) return null;

  const { id, ...order } = row;
  const items = await db
    .select({
      productName: orderItems.productName,
      variantLabel: orderItems.variantLabel,
      unitPrice: orderItems.unitPrice,
      quantity: orderItems.quantity,
    })
    .from(orderItems)
    .where(eq(orderItems.orderId, id))
    .orderBy(asc(orderItems.id));
  return { ...order, items };
}

/** In the order the admin panel shows the buttons. */
export const NEXT_STATUSES: Record<OrderStatus, OrderStatus[]> = {
  new: ["confirmed", "cancelled"],
  confirmed: ["ready", "cancelled"],
  ready: ["picked_up", "cancelled"],
  picked_up: [],
  cancelled: [],
};

const cancelReason = singleLine(1, 300);

export type StatusChange = {
  orderId: number;
  adminId: number;
} & (
  | { to: Exclude<OrderStatus, "new" | "cancelled"> }
  | { to: "cancelled"; reason: string }
);

export type StatusChangeError =
  | { code: "order_not_found" }
  | { code: "invalid_cancel_reason" }
  | { code: "invalid_transition"; from: OrderStatus };

/** Moves an order on. Cancelling puts its items back in stock. */
export async function changeOrderStatus(
  db: Db,
  change: StatusChange,
  now = new Date(),
  telegram = getTelegram(),
): Promise<Result<{ status: OrderStatus }, StatusChangeError>> {
  const { orderId, adminId, to } = change;
  let reason: string | null = null;
  if (change.to === "cancelled") {
    const parsed = cancelReason.safeParse(change.reason);
    if (!parsed.success) return fail({ code: "invalid_cancel_reason" });
    reason = parsed.data;
  }

  return db.transaction(async (tx) => {
    // The second of two parallel changes waits here and sees the new status.
    const [order] = await tx
      .select({
        status: orders.status,
        total: orders.total,
        customerId: orders.customerId,
      })
      .from(orders)
      .where(eq(orders.id, orderId))
      .for("update");
    if (!order) return fail({ code: "order_not_found" });
    if (!NEXT_STATUSES[order.status].includes(to)) {
      return fail({ code: "invalid_transition", from: order.status });
    }

    await tx
      .update(orders)
      .set({ status: to, cancelReason: reason })
      .where(eq(orders.id, orderId));
    await tx.insert(orderStatusHistory).values({
      orderId,
      fromStatus: order.status,
      toStatus: to,
      changedByAdminId: adminId,
    });
    await queueMessages(
      tx,
      telegram,
      { id: orderId, status: to, customerId: order.customerId },
      now,
    );

    if (to === "cancelled") await returnStock(tx, orderId);
    if (to === "picked_up") {
      await tx.insert(payments).values({
        orderId,
        provider: "in_store",
        status: "paid",
        amount: order.total,
        paidAt: now,
      });
    }
    return ok({ status: to });
  });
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
