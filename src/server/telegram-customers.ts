import { and, desc, eq, isNull, or } from "drizzle-orm";
import type { Db } from "@/db/client";
import { customers, orders } from "@/db/schema";
import { stripControls } from "./input";
import type { Telegram } from "./telegram-config";
import type { TelegramUser } from "./telegram-init-data";
import {
  customerMessage,
  getMessageOrder,
  type Message,
} from "./telegram-texts";

/** As long as the name field of the order form allows. */
const MAX_NAME = 60;

/** "Ali Valiyev", or empty for a name without a single usable character. */
export function telegramName(user: TelegramUser): string {
  const name = stripControls(`${user.first_name} ${user.last_name ?? ""}`)
    .replace(/\s+/g, " ")
    .trim();
  return name
    .slice(0, MAX_NAME)
    .replace(/[\ud800-\udbff]$/, "")
    .trim();
}

/**
 * Finds or adds the customer and refreshes the name. One statement of its own,
 * outside of the order transaction, so it never waits while holding a lock.
 */
export async function saveCustomer(
  db: Db,
  user: TelegramUser,
): Promise<number> {
  const values = {
    name: telegramName(user) || "Telegram",
    telegramUsername: user.username ?? null,
  };
  const [customer] = await db
    .insert(customers)
    .values({ telegramId: user.id, ...values })
    .onConflictDoUpdate({ target: customers.telegramId, set: values })
    .returning({ id: customers.id });
  if (!customer) throw new Error("The customer was not saved");
  return customer.id;
}

/**
 * What the order form can fill in. Only orders made inside Telegram count:
 * whoever has the link of a site order can connect it, but its phone number is
 * not shown to them anywhere.
 */
export async function getOrderDefaults(
  db: Db,
  user: TelegramUser,
): Promise<{ name: string; phone: string | null }> {
  const [last] = await db
    .select({ phone: orders.phone })
    .from(orders)
    .innerJoin(customers, eq(customers.id, orders.customerId))
    .where(
      and(eq(customers.telegramId, user.id), eq(orders.source, "mini_app")),
    )
    .orderBy(desc(orders.id))
    .limit(1);
  return { name: telegramName(user), phone: last?.phone ?? null };
}

/** Follows an order without a word about paying. Dashes only take up room. */
export const startPayload = (publicToken: string) =>
  publicToken.replaceAll("-", "");

/** The link next to the card number, to send the receipt through. */
export const payPayload = (orderCode: string) => `pay_${orderCode}`;

/** Which order a `/start` is about; null when it is about none. */
function ordersOf(payload: string) {
  const code = /^pay_([\w-]{1,60})$/.exec(payload)?.[1];
  if (code) return eq(orders.orderCode, code);
  const parts = /^([0-9a-f]{8})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{12})$/.exec(
    payload,
  );
  return parts ? eq(orders.publicToken, parts.slice(1).join("-")) : null;
}

/**
 * Connects the order to this Telegram account and answers with its status.
 * Null for an unknown order and for one that belongs to somebody else: from
 * outside the two look the same.
 */
export async function linkOrder(
  db: Db,
  user: TelegramUser,
  payload: string,
  telegram: Pick<Telegram, "appUrl" | "card">,
): Promise<Message | null> {
  const wanted = ordersOf(payload);
  if (!wanted) return null;
  const [known] = await db
    .select({ customerId: orders.customerId, owner: customers.telegramId })
    .from(orders)
    .leftJoin(customers, eq(customers.id, orders.customerId))
    .where(wanted);
  // Nobody is saved who only tried.
  if (!known || (known.customerId !== null && known.owner !== user.id)) {
    return null;
  }

  const customerId = await saveCustomer(db, user);
  // A status change locks the order too. It either sees the customer and
  // queues a message, or was first, and then the answer below has its status.
  const [order] = await db
    .update(orders)
    .set({ customerId })
    .where(
      and(
        wanted,
        or(isNull(orders.customerId), eq(orders.customerId, customerId)),
      ),
    )
    .returning({ id: orders.id });
  const linked = order && (await getMessageOrder(db, order.id));
  return linked ? customerMessage(linked, telegram, { linked: true }) : null;
}
