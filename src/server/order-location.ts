import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import type { Db } from "@/db/client";
import { customers, orders, payments } from "@/db/schema";
import type { OrderLocation } from "./admin-types";
import type { OrderStatus } from "./orders";
import { fail, ok, type Result } from "./result";
import { getTelegram } from "./telegram-config";
import { queueLocation } from "./telegram-outbox";

// Where the courier has to go, as customers tell it in the chat. Only the shop
// sees it: it goes neither into the log nor to the public page.

const TO_DELIVER: OrderStatus[] = ["new", "confirmed", "on_the_way"];

/** The orders a location from this Telegram account can be for, latest first. */
export async function listOrdersToDeliver(db: Db, telegramId: number) {
  return db
    .select({
      id: orders.id,
      orderNumber: orders.orderNumber,
      total: orders.total,
    })
    .from(orders)
    .innerJoin(customers, eq(customers.id, orders.customerId))
    .where(
      and(
        eq(customers.telegramId, telegramId),
        inArray(orders.status, TO_DELIVER),
      ),
    )
    .orderBy(desc(orders.id));
}

/**
 * Takes the place of an older location. The admins get a pin if the order has
 * been paid for; otherwise the approval sends it. An order that is not this
 * customer's looks like one that needs none.
 */
export async function setOrderLocation(
  db: Db,
  { orderId, telegramId, location }: {
    orderId: number;
    telegramId: number;
    location: OrderLocation;
  },
  now = new Date(),
  telegram = getTelegram(),
): Promise<Result<{ orderNumber: number }, { code: "location_not_needed" }>> {
  return db.transaction(async (tx) => {
    // An approval at the same moment waits here, or has been first: the pin is
    // queued by one of the two, and never by both.
    const [order] = await tx
      .select({
        id: orders.id,
        orderNumber: orders.orderNumber,
        status: orders.status,
        customerId: orders.customerId,
        lat: orders.deliveryLat,
        lng: orders.deliveryLng,
        locationVersion: orders.locationVersion,
      })
      .from(orders)
      .innerJoin(customers, eq(customers.id, orders.customerId))
      .where(and(eq(orders.id, orderId), eq(customers.telegramId, telegramId)))
      .for("update", { of: orders });
    if (!order || !TO_DELIVER.includes(order.status)) {
      return fail({ code: "location_not_needed" });
    }
    const { orderNumber } = order;
    // Pressed twice, or the same update has come twice.
    if (order.lat === location.lat && order.lng === location.lng) {
      return ok({ orderNumber });
    }
    const locationVersion = order.locationVersion + 1;
    await tx
      .update(orders)
      .set({
        deliveryLat: location.lat,
        deliveryLng: location.lng,
        locationVersion,
      })
      .where(eq(orders.id, orderId));
    const [payment] = await tx
      .select({ status: payments.status })
      .from(payments)
      .where(eq(payments.orderId, orderId));
    if (payment?.status === "paid") {
      await queueLocation(tx, telegram, { ...order, locationVersion }, now);
    }
    return ok({ orderNumber });
  });
}

/**
 * Whether to show the button for the location now: the order has none, and the
 * button is not on the screen yet. It then counts as shown.
 */
export async function startAskingLocation(
  db: Db,
  { orderId, telegramId }: { orderId: number; telegramId: number },
): Promise<boolean> {
  const without = db
    .select({ customerId: orders.customerId })
    .from(orders)
    .where(and(eq(orders.id, orderId), isNull(orders.deliveryLat)));
  const asked = await db
    .update(customers)
    .set({ asksLocation: true })
    .where(
      and(
        eq(customers.telegramId, telegramId),
        eq(customers.asksLocation, false),
        inArray(customers.id, without),
      ),
    )
    .returning({ id: customers.id });
  return asked.length > 0;
}

/** Whether the button was on the screen; the caller has to take it away. */
export async function stopAskingLocation(
  db: Db,
  telegramId: number,
): Promise<boolean> {
  const asked = await db
    .update(customers)
    .set({ asksLocation: false })
    .where(
      and(
        eq(customers.telegramId, telegramId),
        eq(customers.asksLocation, true),
      ),
    )
    .returning({ id: customers.id });
  return asked.length > 0;
}
