import { asc, eq, sql } from "drizzle-orm";
import { fullDay } from "@/components/order/order-logic";
import type { Db } from "@/db/client";
import { customers, orderItems, orders, storeSettings } from "@/db/schema";
import { formatPrice } from "@/lib/format";
import { typo } from "@/lib/text";
import { messages } from "@/messages";
import { shopClock } from "./pickup";

const text = messages.telegram.bot;

/** Telegram's limit for a message, counted without the tags. */
const MAX_TEXT = 4096;
/** A name longer than this helps nobody to recognise the thing. */
const MAX_NAME = 120;

export type Message = {
  /** HTML, as Telegram understands it. */
  html: string;
  /** `web_app` opens the Mini App and works only in a private chat. */
  button: { text: string; url: string; kind: "web_app" | "url" } | null;
};

/** For everything that people have typed, before it goes into a message. */
export const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/** Never cuts a character, such as an emoji, in two. */
function clip(value: string, max: number): string {
  if (value.length <= max) return value;
  const cut = value.slice(0, max - 1).replace(/[\ud800-\udbff]$/, "");
  return `${cut}…`;
}

/** What Telegram counts: no tags, and every entity is one character. */
export const visibleLength = (html: string) =>
  html.replace(/<[^>]*>/g, "").replace(/&(?:amp|lt|gt|quot);/g, "x").length;

const bold = (value: string) => `<b>${escapeHtml(value)}</b>`;

export type MessageOrder = NonNullable<
  Awaited<ReturnType<typeof getMessageOrder>>
>;

/** Everything a message about an order needs, except for what is internal. */
export async function getMessageOrder(db: Db, orderId: number) {
  const [order] = await db
    .select({
      id: orders.id,
      publicToken: orders.publicToken,
      orderNumber: orders.orderNumber,
      status: orders.status,
      customerName: orders.customerName,
      phone: orders.phone,
      pickupAt: orders.pickupAt,
      note: orders.note,
      cardText: orders.cardText,
      total: orders.total,
      telegramId: customers.telegramId,
      shopPhone: storeSettings.phone,
      timezone: storeSettings.timezone,
    })
    .from(orders)
    .leftJoin(customers, eq(customers.id, orders.customerId))
    // The settings table always has exactly one row.
    .innerJoin(storeSettings, sql`true`)
    .where(eq(orders.id, orderId));
  if (!order) return null;
  const items = await db
    .select({
      productName: orderItems.productName,
      variantLabel: orderItems.variantLabel,
      unitPrice: orderItems.unitPrice,
      quantity: orderItems.quantity,
    })
    .from(orderItems)
    .where(eq(orderItems.orderId, orderId))
    .orderBy(asc(orderItems.id));
  return { ...order, items };
}

function pickupTime({ pickupAt, timezone }: MessageOrder): string {
  const { date, day, time } = shopClock(pickupAt, timezone);
  return messages.cart.order.pickupAt(fullDay({ date, weekday: day }), time);
}

/** The present status in words. */
export function customerMessage(
  order: MessageOrder,
  appUrl: string | null,
  /** The answer to someone who has just connected the order. */
  { linked = false } = {},
): Message {
  const { status } = order;
  const lines = [bold(text.customer[status].title(order.orderNumber))];
  if (status === "cancelled") {
    // The reason is internal; the shop tells it by phone.
    lines.push(text.customer.cancelled.text(order.shopPhone));
  } else {
    lines.push(text.customer[status].text);
    if (status !== "picked_up") {
      lines.push(
        "",
        `${text.pickup}: ${pickupTime(order)}`,
        `${text.total}: ${formatPrice(order.total)}, ${text.payInShop}`,
      );
      if (linked) lines.push("", text.linked);
    }
  }
  return {
    html: lines.join("\n"),
    button: appUrl
      ? {
          text: text.openOrder,
          url: `${appUrl}/buyurtma/${order.publicToken}`,
          kind: "web_app",
        }
      : null,
  };
}

/** A new order, for the admin group. */
export function adminMessage(
  order: MessageOrder,
  appUrl: string | null,
): Message {
  const head = [
    bold(text.admin.title(order.orderNumber)),
    `${text.admin.customer}: ${escapeHtml(order.customerName)}`,
    `${text.admin.phone}: ${escapeHtml(order.phone)}`,
    `${text.pickup}: ${pickupTime(order)}`,
    "",
  ];
  const tail = ["", bold(`${text.total}: ${formatPrice(order.total)}`)];
  if (order.cardText) {
    tail.push("", bold(text.admin.card), escapeHtml(order.cardText));
  }
  if (order.note) {
    tail.push("", bold(text.admin.note), escapeHtml(order.note));
  }

  const lines = order.items.map(({ productName, variantLabel, ...item }) => {
    const name = clip(typo(productName), MAX_NAME);
    const label = clip(typo(variantLabel), MAX_NAME);
    const price = messages.cart.each(item.quantity, formatPrice(item.unitPrice));
    return `• ${escapeHtml(`${name}, ${label}`)}: ${price}`;
  });
  // What people typed is limited, so only the list of goods can get too long.
  const build = (shown: number) =>
    [
      ...head,
      ...lines.slice(0, shown),
      ...(shown < lines.length ? [text.admin.more(lines.length - shown)] : []),
      ...tail,
    ].join("\n");
  let shown = lines.length;
  while (shown > 0 && visibleLength(build(shown)) > MAX_TEXT) shown--;

  return {
    html: build(shown),
    button: appUrl
      ? {
          text: text.admin.open,
          url: `${appUrl}/admin/buyurtmalar/${order.id}`,
          kind: "url",
        }
      : null,
  };
}
