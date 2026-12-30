import { createHash } from "node:crypto";
import { and, asc, count, desc, eq, sql } from "drizzle-orm";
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
  receipts,
  storeSettings,
} from "@/db/schema";
import { MAX_CARD_TEXT } from "@/lib/cart-limits";
import type { PaymentState } from "./admin-types";
import { cartItems, priceItems, withDelivery, type LineProblem } from "./cart";
import {
  fewLines,
  invalidInput,
  optionalLocation,
  optionalText,
  phone,
  singleLine,
  type InvalidInput,
} from "./input";
import { moveOrder } from "./order-moves";
import { createPayment } from "./payments";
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
  deliveryAddress: fewLines(5, 300),
  location: optionalLocation,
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
 * Locks are taken in a fixed order: submit key, settings, phone, then variants
 * by id.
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

  const { location } = details;
  const requestHash = createHash("sha256")
    .update(
      JSON.stringify([
        source,
        customerId,
        details.name,
        details.phone,
        details.deliveryAddress,
        details.pickupAt.toISOString(),
        details.note,
        details.cardText,
        shownTotal,
        items.map(({ variantId, quantity }) => [variantId, quantity]),
        // Only when there is one: a page from before locations may send its
        // order again, and that has to stay the same order.
        ...(location ? [[location.lat, location.lng]] : []),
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
        deliveryPrice: storeSettings.deliveryPrice,
      })
      .from(storeSettings)
      // The price of the delivery stays what it is until the order is made.
      .for("share");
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

    const { lines, total: goods } = await priceItems(tx, items, { lock: true });
    const total = withDelivery(goods, shop.deliveryPrice);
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
        deliveryAddress: details.deliveryAddress,
        deliveryLat: location?.lat,
        deliveryLng: location?.lng,
        locationVersion: location ? 1 : 0,
        deliveryPrice: shop.deliveryPrice,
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
    await createPayment(tx, { id: order.id, total }, now, telegram);
    await queueMessages(
      tx,
      telegram,
      {
        orderId: order.id,
        customerId,
        customer: "order_created",
        admins: "admin_new_order",
      },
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
  /** Part of `total`; 0 is free, null is agreed by phone. */
  deliveryPrice: number | null;
  total: number;
  payment: PaymentState;
  /** Why the last receipt was refused, while another one is awaited. */
  rejectReason: string | null;
  /** The order is cancelled if nothing has come until then. */
  payBefore: Date | null;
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
 * What anyone holding the order link may see. Customer details, the address, the
 * location, internal ids and the admin's cancel reason stay out. Null for an unknown or
 * broken token. `orderCode` is for `payLink`, the API leaves it out.
 */
export async function getPublicOrder(
  db: Db,
  publicToken: string,
): Promise<(PublicOrder & { orderCode: string }) | null> {
  if (!z.uuid().safeParse(publicToken).success) return null;

  const [row] = await db
    .select({
      id: orders.id,
      orderNumber: orders.orderNumber,
      orderCode: orders.orderCode,
      status: orders.status,
      pickupAt: orders.pickupAt,
      deliveryPrice: orders.deliveryPrice,
      total: orders.total,
      payment: payments.status,
      payBefore: payments.payBefore,
      shop: { phone: storeSettings.phone },
      telegram: sql<boolean>`${orders.customerId} is not null`,
    })
    .from(orders)
    // The settings table always has exactly one row.
    .innerJoin(storeSettings, sql`true`)
    .innerJoin(payments, eq(payments.orderId, orders.id))
    .where(eq(orders.publicToken, publicToken));
  if (!row) return null;

  const { id, payBefore, ...order } = row;
  const paying = order.status === "new" && order.payment === "pending";
  const [receipt] = paying
    ? await db
        .select({ rejectReason: receipts.rejectReason })
        .from(receipts)
        .where(eq(receipts.orderId, id))
        .orderBy(desc(receipts.id))
        .limit(1)
    : [];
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
  return {
    ...order,
    payBefore: paying ? payBefore : null,
    rejectReason: receipt?.rejectReason ?? null,
    items,
  };
}

/**
 * In the order the admin panel shows the buttons. A new order is confirmed only
 * by its payment, see `decidePayment`.
 */
export const NEXT_STATUSES: Record<OrderStatus, OrderStatus[]> = {
  new: ["cancelled"],
  confirmed: ["on_the_way", "cancelled"],
  on_the_way: ["delivered", "cancelled"],
  delivered: [],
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
  | { code: "payment_required" }
  | { code: "invalid_transition"; from: OrderStatus };

/** Moves an order on, except for what its payment decides. */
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
        id: orders.id,
        status: orders.status,
        customerId: orders.customerId,
      })
      .from(orders)
      .where(eq(orders.id, orderId))
      .for("update");
    if (!order) return fail({ code: "order_not_found" });
    if (order.status === "new" && to === "confirmed") {
      return fail({ code: "payment_required" });
    }
    if (!NEXT_STATUSES[order.status].includes(to)) {
      return fail({ code: "invalid_transition", from: order.status });
    }
    await moveOrder(
      tx,
      order,
      to,
      { adminId, cancelReason: reason },
      now,
      telegram,
    );
    return ok({ status: to });
  });
}
