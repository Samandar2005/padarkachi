import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { fullDay } from "@/components/order/order-logic";
import type { Db } from "@/db/client";
import {
  admins,
  customers,
  orderItems,
  orders,
  orderStatusHistory,
  payments,
  productImages,
  productVariants,
  receipts,
  storeSettings,
} from "@/db/schema";
import { formatPrice } from "@/lib/format";
import { typo } from "@/lib/text";
import { messages } from "@/messages";
import { shopClock } from "./pickup";
import type { OrderLocation } from "./admin-types";
import type { CollageProduct } from "./telegram-collage";
import type { Telegram } from "./telegram-config";
import type { PictureName } from "./telegram-pictures";

const text = messages.telegram.bot;

/** Telegram's limit for a message, counted without the tags. */
const MAX_TEXT = 4096;
/** The same for the text under a picture or a file. */
export const MAX_CAPTION = 1024;
/** For the decision that is added later, with a reason of 300 characters. */
export const RESULT_ROOM = 420;
/** For what a paid order gets later: a map link, or that it is off. */
const PAID_ROOM = 80;
/** A name longer than this helps nobody to recognise the thing. */
const MAX_NAME = 120;

export type Button = { text: string } & (
  | { url: string }
  /** Opens the Mini App. Works only in a private chat. */
  | { webApp: string }
  | { copy: string }
  /** Comes back to the bot; at most 64 bytes. */
  | { data: string }
);

export type SentFile = { fileId: string; isDocument: boolean };

export type Message = {
  /** HTML, as Telegram understands it. */
  html: string;
  buttons: Button[][];
  /** One of ours, only for the looks: without it the message still goes out. */
  picture?: PictureName;
  /** Shown together in one picture, for the looks as well. */
  products?: CollageProduct[];
  /** A file that somebody has sent to the bot. */
  file?: SentFile;
  /** More text will be added later, so this much has to stay free. */
  room?: number;
};

/** For everything that people have typed, before it goes into a message. */
export const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/** Never cuts a character, such as an emoji, in two. */
export function clip(value: string, max: number): string {
  if (value.length <= max) return value;
  const cut = value.slice(0, max - 1).replace(/[\ud800-\udbff]$/, "");
  return `${cut}…`;
}

/** What Telegram counts: no tags, and every entity is one character. */
export const visibleLength = (html: string) =>
  html.replace(/<[^>]*>/g, "").replace(/&(?:amp|lt|gt|quot);/g, "x").length;

/**
 * Parts that are each short enough for a message, with nothing left out. No tag
 * of ours spans lines, and what people typed is far shorter than a message.
 */
export function splitHtml(html: string, room = 0): string[] {
  const parts: string[] = [];
  let part = "";
  for (const line of html.split("\n")) {
    const longer = part ? `${part}\n${line}` : line;
    if (part && visibleLength(longer) > MAX_TEXT - room) {
      parts.push(part.trimEnd());
      part = line;
    } else {
      part = longer;
    }
  }
  return [...parts, part];
}

const bold = (value: string) => `<b>${escapeHtml(value)}</b>`;

export type MessageOrder = NonNullable<
  Awaited<ReturnType<typeof getMessageOrder>>
>;

/** Everything that some message about an order needs. */
export async function getMessageOrder(db: Db, orderId: number) {
  const [row] = await db
    .select({
      id: orders.id,
      publicToken: orders.publicToken,
      orderNumber: orders.orderNumber,
      status: orders.status,
      customerName: orders.customerName,
      phone: orders.phone,
      deliveryAddress: orders.deliveryAddress,
      lat: orders.deliveryLat,
      lng: orders.deliveryLng,
      locationVersion: orders.locationVersion,
      deliveryPrice: orders.deliveryPrice,
      pickupAt: orders.pickupAt,
      note: orders.note,
      cardText: orders.cardText,
      total: orders.total,
      payment: payments.status,
      payBefore: payments.payBefore,
      telegramId: customers.telegramId,
      shopPhone: storeSettings.phone,
      timezone: storeSettings.timezone,
      cardNumber: storeSettings.cardNumber,
      cardHolder: storeSettings.cardHolder,
    })
    .from(orders)
    .innerJoin(payments, eq(payments.orderId, orders.id))
    .leftJoin(customers, eq(customers.id, orders.customerId))
    // The settings table always has exactly one row.
    .innerJoin(storeSettings, sql`true`)
    .where(eq(orders.id, orderId));
  if (!row) return null;
  const { lat, lng, ...order } = row;
  const location: OrderLocation | null =
    lat !== null && lng !== null ? { lat, lng } : null;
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
  const [lastReceipt] = await db
    .select({ id: receipts.id, rejectReason: receipts.rejectReason })
    .from(receipts)
    .where(eq(receipts.orderId, orderId))
    .orderBy(desc(receipts.id))
    .limit(1);
  const byServer = await db.$count(
    orderStatusHistory,
    and(
      eq(orderStatusHistory.orderId, orderId),
      eq(orderStatusHistory.toStatus, "cancelled"),
      isNull(orderStatusHistory.changedByAdminId),
    ),
  );
  return {
    ...order,
    location,
    items,
    lastReceipt: lastReceipt ?? null,
    /** The server cancels only what nobody has paid for. */
    unpaid: byServer > 0,
  };
}

/** What was ordered with its first photos: one entry per product. */
export async function getOrderProducts(
  db: Db,
  orderId: number,
): Promise<CollageProduct[]> {
  const rows = await db
    .select({
      name: orderItems.productName,
      quantity: orderItems.quantity,
      productId: productVariants.productId,
      image: sql<string | null>`(
        select ${productImages.path} from ${productImages}
        where ${productImages.productId} = ${productVariants.productId}
        order by ${productImages.sortOrder}, ${productImages.id} limit 1)`,
    })
    .from(orderItems)
    // Not there any more when the product has been deleted since.
    .leftJoin(productVariants, eq(productVariants.id, orderItems.variantId))
    .where(eq(orderItems.orderId, orderId))
    .orderBy(asc(orderItems.id));
  const found = new Map<number | string, CollageProduct>();
  for (const { productId, name, image, quantity } of rows) {
    const key = productId ?? name;
    const same = found.get(key);
    if (same) same.quantity += quantity;
    else found.set(key, { name: typo(name), image, quantity });
  }
  return [...found.values()];
}

export type MessageReceipt = NonNullable<
  Awaited<ReturnType<typeof getMessageReceipt>>
>;

export async function getMessageReceipt(db: Db, receiptId: number) {
  const [receipt] = await db
    .select({
      id: receipts.id,
      orderId: receipts.orderId,
      fileId: receipts.fileId,
      isDocument: receipts.isDocument,
      state: receipts.state,
      rejectReason: receipts.rejectReason,
      decidedBy: admins.name,
    })
    .from(receipts)
    .leftJoin(admins, eq(admins.id, receipts.decidedByAdminId))
    .where(eq(receipts.id, receiptId));
  return receipt ?? null;
}

function deliveryTime({ pickupAt, timezone }: MessageOrder): string {
  const { date, day, time } = shopClock(pickupAt, timezone);
  return text.at(fullDay({ date, weekday: day }), time);
}

function payTime({ payBefore, timezone }: MessageOrder): string | null {
  if (!payBefore) return null;
  const { date, time } = shopClock(payBefore, timezone);
  const [, month, day] = date.split("-").map(Number);
  const name = messages.shop.months[(month ?? 0) - 1] ?? "";
  return text.until(messages.cart.date(day ?? 0, name), time);
}

const deliveryPrice = ({ deliveryPrice: price }: MessageOrder): string =>
  price === null
    ? text.deliveryByPhone
    : price === 0
      ? text.deliveryFree
      : text.deliveryIncluded(formatPrice(price));

const groupCard = (number: string) => number.replace(/(.{4})(?=.)/g, "$1 ");

/** What to pay, where to and until when. */
function howToPay(
  order: MessageOrder,
): { lines: string[]; buttons: Button[][] } {
  const sum = `💰 ${text.pay.sum}: ${bold(formatPrice(order.total))}`;
  const { cardNumber, cardHolder } = order;
  if (!cardNumber) {
    const phone = order.shopPhone && escapeHtml(order.shopPhone);
    return { lines: [sum, "", `📞 ${text.pay.byPhone(phone)}`], buttons: [] };
  }
  const before = payTime(order);
  return {
    lines: [
      sum,
      `💳 ${text.pay.card}: <code>${groupCard(cardNumber)}</code>`,
      ...(cardHolder ? [`👤 ${text.pay.holder}: ${bold(cardHolder)}`] : []),
      ...(before ? [`⏳ ${text.pay.before}: ${bold(before)}`] : []),
      "",
      `📎 ${text.pay.then}`,
    ],
    buttons: [[{ text: text.copyCard, copy: cardNumber }]],
  };
}

/**
 * Where the order is now, in words. The address and the phone stay out: whoever
 * has the link of an order made on the site can connect it.
 */
export function customerMessage(
  order: MessageOrder,
  { appUrl }: Pick<Telegram, "appUrl">,
  /** The answer to someone who has just connected the order. */
  { linked = false } = {},
): Message {
  const number = text.order(order.orderNumber);
  const { customer } = text;
  const open: Button[][] = appUrl
    ? [
        [
          {
            text: text.openOrder,
            webApp: `${appUrl}/buyurtma/${order.publicToken}`,
          },
        ],
      ]
    : [];
  const message = (
    picture: PictureName,
    lines: string[],
    buttons: Button[][] = [],
  ): Message => ({
    html: lines.join("\n"),
    buttons: [...buttons, ...open],
    picture,
  });
  const delivery = [`🚚 ${text.delivery}: ${deliveryTime(order)}`];
  const followed = linked ? ["", `🔔 ${text.linked}`] : [];

  switch (order.status) {
    case "new": {
      const rejected = order.lastReceipt?.rejectReason;
      if (order.payment !== "pending") {
        const { title, text: next } = customer.waiting;
        return message("qabul", [
          `🧾 ${bold(title(number))}`,
          next,
          "",
          ...delivery,
          ...followed,
        ]);
      }
      const pay = howToPay(order);
      if (rejected) {
        const { title, reason, text: next } = customer.rejected;
        const again: Button[][] = [
          [{ text: text.receipt.again, data: `again:${order.id}` }],
        ];
        return message(
          "bekor",
          [
            `❗️ ${bold(title(number))}`,
            `${reason}: ${bold(typo(rejected))}`,
            "",
            next,
            "",
            ...pay.lines,
            ...followed,
          ],
          [...again, ...pay.buttons],
        );
      }
      const { title, text: thanks } = customer.pending;
      return message(
        "qabul",
        [
          `🎁 ${bold(title(number))}`,
          thanks,
          "",
          ...pay.lines,
          "",
          ...delivery,
          deliveryPrice(order),
          ...followed,
        ],
        pay.buttons,
      );
    }
    case "confirmed": {
      const { title, text: next } = customer.confirmed;
      return message("tolov", [
        `✅ ${bold(title(number))}`,
        next,
        "",
        ...delivery,
        ...followed,
      ]);
    }
    case "on_the_way": {
      const { title, text: next } = customer.on_the_way;
      return message("kuryer", [
        `🚚 ${bold(title(number))}`,
        next,
        ...(order.deliveryPrice === null ? ["", text.deliveryByPhone] : []),
        ...followed,
      ]);
    }
    case "delivered": {
      const { title, text: next } = customer.delivered;
      return message("yetkazildi", [`🎉 ${bold(title(number))}`, next]);
    }
    case "cancelled": {
      const { title, refund, refunded, text: help } = customer.cancelled;
      const phone = order.shopPhone && escapeHtml(order.shopPhone);
      // The reason is internal; the shop tells it by phone.
      return message("bekor", [
        `✖️ ${bold(title(number))}`,
        ...(order.unpaid
          ? [customer.unpaid.text, "", customer.unpaid.paid(phone)]
          : [
              ...(order.payment === "refund_due" ? [refund] : []),
              ...(order.payment === "refunded" ? [refunded] : []),
              help(phone),
            ]),
      ]);
    }
  }
}

/** What has become of a receipt, or null while it waits. */
export function receiptResult({
  state,
  decidedBy,
  rejectReason,
}: Pick<MessageReceipt, "state" | "decidedBy" | "rejectReason">):
  | string
  | null {
  const { admin } = text;
  const by = decidedBy ? `: ${decidedBy}` : "";
  switch (state) {
    case "waiting":
      return null;
    case "approved":
      return `✅ ${admin.approved}${by}`;
    case "rejected":
      return `❌ ${admin.rejected}${by}\n${admin.reason}: ${typo(rejectReason ?? "")}`;
    case "replaced":
      return `🔁 ${admin.replaced}`;
    case "order_cancelled":
      return `✖️ ${admin.orderCancelled}${by}`;
  }
}

/** The first line is the result, what follows explains it. */
function resultHtml(result: string): string {
  const [first = "", ...rest] = result.split("\n");
  return [bold(first), ...rest.map(escapeHtml)].join("\n");
}

/**
 * For the admins: a new order, or a receipt to check. A receipt that has been
 * decided on gets the result and loses its buttons.
 */
export function adminMessage(
  order: MessageOrder,
  { appUrl }: Pick<Telegram, "appUrl">,
  {
    receipt = null,
    alsoSentFor = [],
  }: { receipt?: MessageReceipt | null; alsoSentFor?: number[] } = {},
): Message {
  const { admin } = text;
  const number = text.order(order.orderNumber);
  const result = receipt && receiptResult(receipt);
  const head = [
    ...(receipt
      ? [`🧾 ${bold(admin.receipt)}`, admin.orderLine(number)]
      : [`🛍 ${bold(admin.newOrder(number))}`]),
    ...(alsoSentFor.length > 0
      ? [
          "",
          `⚠️ ${bold(admin.alsoSentFor(alsoSentFor.map(text.order).join(", ")))}`,
        ]
      : []),
    "",
    `👤 ${escapeHtml(order.customerName)}`,
    `📞 ${escapeHtml(order.phone)}`,
    `📍 ${escapeHtml(order.deliveryAddress)}`,
    `🚚 ${deliveryTime(order)}`,
    "",
  ];
  const tail = [
    `💰 ${bold(`${text.total}: ${formatPrice(order.total)}`)}`,
    deliveryPrice(order),
  ];
  if (order.cardText) {
    tail.push("", `💌 ${bold(admin.card)}`, escapeHtml(order.cardText));
  }
  if (order.note) {
    tail.push("", `📝 ${bold(admin.note)}`, escapeHtml(order.note));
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
      ...(shown < lines.length ? [admin.more(lines.length - shown)] : []),
      ...tail,
    ].join("\n");
  const room = receipt ? RESULT_ROOM : 0;
  let shown = lines.length;
  while (shown > 0 && visibleLength(build(shown)) + room > MAX_TEXT) shown--;

  const html = build(shown);
  if (result) {
    return { html: `${html}\n\n${resultHtml(result)}`, buttons: [] };
  }
  return {
    html,
    buttons: receipt
      ? [...decisionButtons(receipt.id), ...panelButtons(appUrl)]
      : panelButtons(appUrl),
    ...(receipt && {
      file: { fileId: receipt.fileId, isDocument: receipt.isDocument },
      room,
    }),
  };
}

/** Signs in with the Telegram account, so it works without a password. */
export const panelButtons = (appUrl: string | null): Button[][] =>
  appUrl
    ? [[{ text: text.admin.open, webApp: `${appUrl}/admin/telegram` }]]
    : [];

const mapUrl = ({ lat, lng }: OrderLocation) =>
  // Never in the form 1e-7, which maps do not read.
  `https://yandex.uz/maps/?pt=${lng.toFixed(6)},${lat.toFixed(6)}&z=17&l=map`;

/**
 * A paid order, for the admin to pass on to the shops: with all they need to
 * send it, and without prices and links to our own pages. Telegram drops the
 * buttons from what is passed on.
 */
export function paidMessage(
  order: MessageOrder,
  products?: CollageProduct[],
): Message {
  const { admin } = text;
  const { paid } = admin;
  const items = order.items.map(
    ({ productName, variantLabel, quantity }) =>
      `• ${escapeHtml(typo(`${productName}, ${variantLabel}`))} ×\u00a0${quantity}`,
  );
  const lines = [
    `✅ ${bold(paid.title)}`,
    admin.orderLine(text.order(order.orderNumber)),
    "",
    ...items,
    "",
    `🚚 ${text.delivery}: ${bold(deliveryTime(order))}`,
    `📍 ${escapeHtml(order.deliveryAddress)}`,
  ];
  if (order.location) {
    const url = escapeHtml(mapUrl(order.location));
    lines.push(`🗺 <a href="${url}">${paid.map}</a>`);
  }
  lines.push(
    `👤 ${escapeHtml(order.customerName)}`,
    `📞 ${escapeHtml(order.phone)}`,
  );
  if (order.cardText) {
    lines.push("", `💌 ${bold(admin.card)}`, escapeHtml(order.cardText));
  }
  if (order.note) {
    lines.push("", `📝 ${bold(admin.note)}`, escapeHtml(order.note));
  }
  if (order.status === "cancelled") {
    lines.push("", `✖️ ${bold(paid.cancelled)}`);
  }
  return {
    html: lines.join("\n"),
    buttons: stepButtons(order),
    room: PAID_ROOM,
    products,
  };
}

const stepButtons = ({ id, status }: MessageOrder): Button[][] => {
  const { onTheWay, delivered } = text.admin.paid;
  if (status === "confirmed") return [[{ text: onTheWay, data: `way:${id}` }]];
  return status === "on_the_way"
    ? [[{ text: delivered, data: `done:${id}` }]]
    : [];
};

export const decisionButtons = (receiptId: number): Button[][] => [
  [
    { text: text.admin.approve, data: `ok:${receiptId}` },
    { text: text.admin.reject, data: `no:${receiptId}` },
  ],
];

export const reasonButtons = (receiptId: number): Button[][] => [
  ...text.admin.reasons.map((reason, index) => [
    { text: reason, data: `why:${receiptId}:${index}` },
  ]),
  [{ text: text.admin.otherReason, data: `other:${receiptId}` }],
  [{ text: text.admin.back, data: `back:${receiptId}` }],
];
