import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
  not,
  notExists,
  or,
  sql,
} from "drizzle-orm";
import { alias, type AnyPgColumn } from "drizzle-orm/pg-core";
import type { Db } from "@/db/client";
import {
  admins,
  orders,
  receipts,
  telegramMessageKind,
  telegramMessages,
  telegramOrderCopies,
  telegramReceiptCopies,
} from "@/db/schema";
import type { OrderLocation } from "./admin-types";
import type { OrderStatus } from "./orders";
import { alsoSentFor } from "./receipts";
import {
  logTelegramError,
  readFailure,
  type FailedCall,
  type TelegramFailure,
} from "./telegram-api";
import type { Telegram } from "./telegram-config";
import type { SentMessage } from "./telegram-send";
import {
  adminMessage,
  customerMessage,
  getMessageOrder,
  getMessageReceipt,
  getOrderProducts,
  paidMessage,
  type Message,
  type MessageOrder,
  type MessageReceipt,
} from "./telegram-texts";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

/**
 * Longer than a delivery can take, which is up to four calls. After it, a
 * crashed sender's row is free.
 */
const LEASE = MINUTE;
/** Later than this, a message would confuse more than it helps. */
const MAX_AGE = 12 * HOUR;
/** But receipts have to be checked, and paid orders sent, however late. */
const MAX_WORK_AGE = 7 * 24 * HOUR;
/** The last pause repeats until the message is too old. */
const PAUSES = [20 * SECOND, MINUTE, 5 * MINUTE, 15 * MINUTE, 60 * MINUTE];
/** Buttons that stay on are only ugly: pressing them changes nothing. */
const MAX_EDIT_ATTEMPTS = 16;

type Kind = (typeof telegramMessageKind.enumValues)[number];
export type AdminKind = Extract<Kind, `admin_${string}`>;
export type CustomerKind = Exclude<Kind, AdminKind>;

const ADMIN_KINDS: AdminKind[] = [
  "admin_new_order",
  "admin_receipt",
  "admin_paid",
  "admin_location",
];
const isForAdmins = (kind: Kind) => ADMIN_KINDS.some((name) => name === kind);

/** What an admin has to act on, so the status alone does not outdate it. */
type WorkKind = "admin_receipt" | "admin_paid" | "admin_location";
const isWork = (kind: Kind): kind is WorkKind =>
  kind === "admin_receipt" || kind === "admin_paid" || kind === "admin_location";

/** The status a message tells about. With any other one it is out of date. */
const ABOUT: Record<Exclude<Kind, WorkKind>, OrderStatus> = {
  order_created: "new",
  order_confirmed: "confirmed",
  order_on_the_way: "on_the_way",
  order_delivered: "delivered",
  order_cancelled: "cancelled",
  receipt_rejected: "new",
  admin_new_order: "new",
};

export type News = {
  orderId: number;
  /** Null when the order is not connected to a Telegram account. */
  customerId: number | null;
  customer?: CustomerKind;
  /** Goes to every connected admin. */
  admins?: AdminKind;
  receiptId?: number;
  locationVersion?: number;
};

/** Call it in the transaction that makes the news. */
export async function queueMessages(
  tx: Db,
  telegram: Telegram | null,
  news: News,
  now: Date,
): Promise<void> {
  if (!telegram) return;
  const rows: { kind: Kind; adminId: number | null }[] = [];
  if (news.customer && news.customerId !== null) {
    rows.push({ kind: news.customer, adminId: null });
  }
  if (news.admins) {
    const connected = await tx
      .select({ id: admins.id })
      .from(admins)
      .where(and(eq(admins.isActive, true), isNotNull(admins.telegramId)))
      .orderBy(asc(admins.id));
    for (const { id } of connected) {
      rows.push({ kind: news.admins, adminId: id });
    }
  }
  if (rows.length === 0) return;
  await tx
    .insert(telegramMessages)
    .values(
      rows.map((row) => ({
        ...row,
        orderId: news.orderId,
        receiptId: news.receiptId ?? null,
        locationVersion: news.locationVersion ?? null,
        nextAttemptAt: now,
        createdAt: now,
      })),
    )
    .onConflictDoNothing();
}

/**
 * The pin for an order that is paid. Every location of the order goes out once.
 * Call it in the transaction that holds the lock of the order.
 */
export async function queueLocation(
  tx: Db,
  telegram: Telegram | null,
  order: { id: number; customerId: number | null; locationVersion: number },
  now: Date,
): Promise<void> {
  const { id, customerId, locationVersion } = order;
  // No location has ever been given.
  if (locationVersion === 0) return;
  await queueMessages(
    tx,
    telegram,
    { orderId: id, customerId, admins: "admin_location", locationVersion },
    now,
  );
}

export type Sender = {
  telegram: Telegram;
  send: (chatId: number, message: Message) => Promise<SentMessage>;
  /** A pin, as an answer to the message about its order if that is known. */
  sendLocation: (
    chatId: number,
    location: OrderLocation,
    replyTo: number | null,
  ) => Promise<unknown>;
  /** Changes a message; null leaves its text and only takes the buttons off. */
  edit: (
    chatId: number,
    sent: SentMessage,
    message: Message | null,
  ) => Promise<unknown>;
};

export type Round = {
  /** Telegram asked for silence until then. */
  pausedUntil?: number;
};

/** What a failed call means for the rest of the round; null to go on. */
function endOfRound(call: FailedCall | null, now: Date): Round | null {
  if (!call) return null;
  // The next one would only run into the same trouble; a later round asks.
  if (call.failure === "rate_limited") {
    const pause = (call.retryAfterSeconds ?? 0) * SECOND;
    return { pausedUntil: now.getTime() + pause };
  }
  return call.failure === "unreachable" || call.failure === "bad_token"
    ? {}
    : null;
}

const isFinal = ({ failure }: FailedCall) =>
  failure === "blocked" ||
  failure === "chat_not_found" ||
  failure === "rejected";

const pauseAfter = (attempts: number, { retryAfterSeconds }: FailedCall) =>
  retryAfterSeconds === undefined
    ? (PAUSES[Math.min(attempts, PAUSES.length) - 1] ?? MINUTE)
    : retryAfterSeconds * SECOND;

/**
 * Sends everything that is due, one by one. Several senders can run at the same
 * time: each takes its own rows. No transaction is open during a call.
 */
export async function sendDueMessages(
  db: Db,
  sender: Sender,
  clock: () => Date = () => new Date(),
): Promise<Round> {
  for (;;) {
    const row = await claim(db, clock());
    if (!row) break;
    const end = endOfRound(await deliver(db, sender, row, clock()), clock());
    if (end) return end;
  }
  // After them, so that what was decided on while it was being sent is found.
  const closed = await closeCopies(db, sender, clock);
  return closed ?? (await updateOrderCopies(db, sender, clock)) ?? {};
}

type Row = typeof telegramMessages.$inferSelect;

/** Notes down a message with buttons, after it has left. */
type Remember = ((now: Date) => Promise<void>) | null;

async function claim(db: Db, now: Date): Promise<Row | undefined> {
  // A pin says nothing about its order, so it waits for the message that does.
  const paid = alias(telegramMessages, "paid");
  const paidIsWaiting = db
    .select({ id: paid.id })
    .from(paid)
    .where(
      and(
        eq(paid.orderId, telegramMessages.orderId),
        eq(paid.adminId, telegramMessages.adminId),
        eq(paid.kind, "admin_paid"),
        eq(paid.status, "pending"),
      ),
    );
  const due = db
    .select({ id: telegramMessages.id })
    .from(telegramMessages)
    .where(
      and(
        eq(telegramMessages.status, "pending"),
        lte(telegramMessages.nextAttemptAt, now),
        or(
          ne(telegramMessages.kind, "admin_location"),
          notExists(paidIsWaiting),
        ),
      ),
    )
    .orderBy(asc(telegramMessages.nextAttemptAt), asc(telegramMessages.id))
    .limit(1)
    .for("update", { of: telegramMessages, skipLocked: true });
  const [row] = await db
    .update(telegramMessages)
    .set({
      attempts: sql`${telegramMessages.attempts} + 1`,
      nextAttemptAt: new Date(now.getTime() + LEASE),
    })
    .where(eq(telegramMessages.id, sql`(${due})`))
    .returning();
  return row;
}

/** Handles one claimed row. Returns the failure if the call did not work. */
async function deliver(db: Db, sender: Sender, row: Row, now: Date) {
  const close = (
    status: "sent" | "failed" | "skipped",
    error: TelegramFailure | "expired" | null = null,
  ) => update(db, row, { status, error, finishedAt: now });

  const order = await getMessageOrder(db, row.orderId);
  const chatId =
    row.adminId !== null
      ? await adminChat(db, row.adminId)
      : // Without an admin it was meant for the group of old.
        isForAdmins(row.kind)
        ? null
        : order?.telegramId;
  const send =
    order && chatId && (await prepare(db, sender, row, order, chatId));
  if (!send) {
    await close("skipped");
    return null;
  }
  const age = now.getTime() - row.createdAt.getTime();
  if (age > (isWork(row.kind) ? MAX_WORK_AGE : MAX_AGE)) {
    await close("failed", (row.error as TelegramFailure | null) ?? "expired");
    return null;
  }

  let remember: Remember;
  try {
    remember = await send();
  } catch (error) {
    const call = readFailure(error);
    logTelegramError(`message ${row.id}`, error);
    if (isFinal(call)) {
      await close("failed", call.failure);
    } else {
      await update(db, row, {
        error: call.failure,
        nextAttemptAt: new Date(now.getTime() + pauseAfter(row.attempts, call)),
      });
    }
    return call;
  }
  await remember?.(now);
  await close("sent");
  return null;
}

/** Null as soon as the admin is disconnected or disabled. */
async function adminChat(db: Db, adminId: number): Promise<number | null> {
  const [admin] = await db
    .select({ telegramId: admins.telegramId })
    .from(admins)
    .where(and(eq(admins.id, adminId), eq(admins.isActive, true)));
  return admin?.telegramId ?? null;
}

/** The call to make. Null when something newer has overtaken the message. */
async function prepare(
  db: Db,
  sender: Sender,
  { kind, receiptId, locationVersion }: Row,
  order: MessageOrder,
  chatId: number,
): Promise<(() => Promise<Remember>) | null> {
  const { telegram } = sender;
  if (kind === "admin_receipt") {
    // Only the receipt itself counts here, whatever else happens to the order.
    const receipt = receiptId && (await getMessageReceipt(db, receiptId));
    if (!receipt || receipt.state !== "waiting") return null;
    const message = await receiptMessage(db, telegram, order, receipt);
    return async () => {
      const sent = await sender.send(chatId, message);
      return (now) => rememberCopy(db, receipt.id, chatId, sent, now);
    };
  }
  if (kind === "admin_paid" || kind === "admin_location") {
    if (!isToSend(order)) return null;
    if (kind === "admin_location") {
      const { location } = order;
      if (!location || order.locationVersion !== locationVersion) return null;
      const replyTo = await findOrderCopy(db, order.id, chatId);
      return async () => {
        await sender.sendLocation(chatId, location, replyTo);
        return null;
      };
    }
    const message = paidMessage(order, await getOrderProducts(db, order.id));
    return async () => {
      const sent = await sender.send(chatId, message);
      return (now) => rememberOrderCopy(db, order, chatId, sent, now);
    };
  }
  if (order.status !== ABOUT[kind]) return null;
  // By now the customer has sent another receipt.
  if (
    kind === "receipt_rejected" &&
    (order.payment !== "pending" || order.lastReceipt?.id !== receiptId)
  ) {
    return null;
  }
  const message =
    kind === "admin_new_order"
      ? adminMessage(order, telegram)
      : customerMessage(order, telegram);
  return async () => {
    await sender.send(chatId, message);
    return null;
  };
}

/** Paid, and neither cancelled nor with the customer already. */
const isToSend = ({ status, payment }: MessageOrder) =>
  payment === "paid" && status !== "cancelled" && status !== "delivered";

/** The receipt itself with everything needed to check it, or its result. */
export async function receiptMessage(
  db: Db,
  telegram: Telegram,
  order: MessageOrder,
  receipt: MessageReceipt,
): Promise<Message> {
  const sent = await alsoSentFor(db, [receipt.id]);
  return adminMessage(order, telegram, {
    receipt,
    alsoSentFor: sent.get(receipt.id) ?? [],
  });
}

/** Does nothing if another sender has taken the row over meanwhile. */
async function update(
  db: Db,
  { id, attempts }: Row,
  values: Partial<typeof telegramMessages.$inferInsert>,
) {
  await db
    .update(telegramMessages)
    .set(values)
    .where(
      and(
        eq(telegramMessages.id, id),
        eq(telegramMessages.attempts, attempts),
        eq(telegramMessages.status, "pending"),
      ),
    );
}

/* Messages with buttons that decide on a receipt */

/**
 * Call it for every such message. If the receipt has been decided on by now,
 * the next round takes the buttons off again.
 */
export async function rememberCopy(
  db: Db,
  receiptId: number,
  chatId: number,
  { messageId, isCaption }: SentMessage,
  now = new Date(),
): Promise<void> {
  const open = { attempts: 0, nextAttemptAt: now, finishedAt: null };
  await db
    .insert(telegramReceiptCopies)
    .values({ receiptId, chatId, messageId, isCaption, ...open })
    // Somebody has pressed a button that should be gone.
    .onConflictDoUpdate({
      target: [telegramReceiptCopies.chatId, telegramReceiptCopies.messageId],
      set: open,
    });
}

/** Copies in the admin group of old are left as they are. */
const inPrivate = (chatId: AnyPgColumn) => gt(chatId, 0);

/** Takes the buttons off every copy of the receipts that are decided on. */
async function closeCopies(
  db: Db,
  sender: Sender,
  clock: () => Date,
): Promise<Round | null> {
  for (;;) {
    const copy = await claimCopy(db, clock());
    if (!copy) return null;
    const end = endOfRound(await closeCopy(db, sender, copy, clock()), clock());
    if (end) return end;
  }
}

type Copy = typeof telegramReceiptCopies.$inferSelect;

async function claimCopy(db: Db, now: Date): Promise<Copy | undefined> {
  const copies = telegramReceiptCopies;
  const due = db
    .select({ chatId: copies.chatId, messageId: copies.messageId })
    .from(copies)
    .innerJoin(receipts, eq(receipts.id, copies.receiptId))
    .where(
      and(
        isNull(copies.finishedAt),
        ne(receipts.state, "waiting"),
        inPrivate(copies.chatId),
        lte(copies.nextAttemptAt, now),
      ),
    )
    .orderBy(asc(copies.nextAttemptAt))
    .limit(1)
    .for("update", { of: copies, skipLocked: true });
  const [copy] = await db
    .update(copies)
    .set({
      attempts: sql`${copies.attempts} + 1`,
      nextAttemptAt: new Date(now.getTime() + LEASE),
    })
    .where(sql`(${copies.chatId}, ${copies.messageId}) = (${due})`)
    .returning();
  return copy;
}

async function closeCopy(db: Db, sender: Sender, copy: Copy, now: Date) {
  const { chatId, messageId, isCaption } = copy;
  const receipt = await getMessageReceipt(db, copy.receiptId);
  const order = receipt && (await getMessageOrder(db, receipt.orderId));
  // Somebody who is no admin any more learns nothing new.
  const message =
    order && (await isAdminChat(db, chatId))
      ? await receiptMessage(db, sender.telegram, order, receipt)
      : null;

  let failed: FailedCall | null = null;
  try {
    const sent = { messageId, isCaption };
    await sender.edit(chatId, sent, message);
  } catch (error) {
    failed = readFailure(error);
    logTelegramError("receipt copy", error);
  }
  const again =
    failed && !isFinal(failed) && copy.attempts < MAX_EDIT_ATTEMPTS
      ? pauseAfter(copy.attempts, failed)
      : null;
  await db
    .update(telegramReceiptCopies)
    .set(
      again === null
        ? { finishedAt: now }
        : { nextAttemptAt: new Date(now.getTime() + again) },
    )
    .where(
      and(
        eq(telegramReceiptCopies.chatId, chatId),
        eq(telegramReceiptCopies.messageId, messageId),
        eq(telegramReceiptCopies.attempts, copy.attempts),
      ),
    );
  return failed;
}

/* Messages with the button for the next step of a paid order */

/**
 * Call it for every such message, with the order as the message shows it, or
 * with only its id when that is not known: the next round then writes it anew.
 */
export async function rememberOrderCopy(
  db: Db,
  order: { id: number } & Partial<
    Pick<MessageOrder, "status" | "locationVersion">
  >,
  chatId: number,
  { messageId, isCaption }: SentMessage,
  now = new Date(),
): Promise<void> {
  const open = {
    shownStatus: order.status ?? null,
    shownLocation: order.locationVersion ?? null,
    attempts: 0,
    nextAttemptAt: now,
    finishedAt: null,
  };
  await db
    .insert(telegramOrderCopies)
    .values({ orderId: order.id, chatId, messageId, isCaption, ...open })
    .onConflictDoUpdate({
      target: [telegramOrderCopies.chatId, telegramOrderCopies.messageId],
      set: open,
    });
}

/** The message about a paid order in this chat, for the pin to answer to. */
async function findOrderCopy(db: Db, orderId: number, chatId: number) {
  const [copy] = await db
    .select({ messageId: telegramOrderCopies.messageId })
    .from(telegramOrderCopies)
    .where(
      and(
        eq(telegramOrderCopies.orderId, orderId),
        eq(telegramOrderCopies.chatId, chatId),
      ),
    )
    .orderBy(desc(telegramOrderCopies.messageId))
    .limit(1);
  return copy?.messageId ?? null;
}

/** Brings every copy in step with its order. */
async function updateOrderCopies(
  db: Db,
  sender: Sender,
  clock: () => Date,
): Promise<Round | null> {
  for (;;) {
    const copy = await claimOrderCopy(db, clock());
    if (!copy) return null;
    const failed = await updateOrderCopy(db, sender, copy, clock());
    const end = endOfRound(failed, clock());
    if (end) return end;
  }
}

type OrderCopy = typeof telegramOrderCopies.$inferSelect;

async function claimOrderCopy(
  db: Db,
  now: Date,
): Promise<OrderCopy | undefined> {
  const copies = telegramOrderCopies;
  const due = db
    .select({ chatId: copies.chatId, messageId: copies.messageId })
    .from(copies)
    .innerJoin(orders, eq(orders.id, copies.orderId))
    .where(
      and(
        isNull(copies.finishedAt),
        sql`(${copies.shownStatus}, ${copies.shownLocation})
          is distinct from (${orders.status}, ${orders.locationVersion})`,
        lte(copies.nextAttemptAt, now),
      ),
    )
    .orderBy(asc(copies.nextAttemptAt))
    .limit(1)
    .for("update", { of: copies, skipLocked: true });
  const [copy] = await db
    .update(copies)
    .set({
      attempts: sql`${copies.attempts} + 1`,
      nextAttemptAt: new Date(now.getTime() + LEASE),
    })
    .where(sql`(${copies.chatId}, ${copies.messageId}) = (${due})`)
    .returning();
  return copy;
}

async function updateOrderCopy(
  db: Db,
  sender: Sender,
  { orderId, chatId, messageId, isCaption, attempts }: OrderCopy,
  now: Date,
) {
  const order = await getMessageOrder(db, orderId);
  // Somebody who is no admin any more learns nothing new.
  const message =
    order && (await isAdminChat(db, chatId)) ? paidMessage(order) : null;

  let failed: FailedCall | null = null;
  try {
    await sender.edit(chatId, { messageId, isCaption }, message);
  } catch (error) {
    failed = readFailure(error);
    logTelegramError("order copy", error);
  }
  const again =
    failed && !isFinal(failed) && attempts < MAX_EDIT_ATTEMPTS
      ? pauseAfter(attempts, failed)
      : null;
  const isLast = failed !== null || !message || message.buttons.length === 0;
  await db
    .update(telegramOrderCopies)
    .set(
      again !== null
        ? { nextAttemptAt: new Date(now.getTime() + again) }
        : {
            shownStatus: order?.status,
            shownLocation: order?.locationVersion,
            attempts: 0,
            nextAttemptAt: now,
            finishedAt: isLast ? now : null,
          },
    )
    .where(
      and(
        eq(telegramOrderCopies.chatId, chatId),
        eq(telegramOrderCopies.messageId, messageId),
        eq(telegramOrderCopies.attempts, attempts),
      ),
    );
  return failed;
}

async function isAdminChat(db: Db, telegramId: number): Promise<boolean> {
  const found = await db.$count(
    admins,
    and(eq(admins.telegramId, telegramId), eq(admins.isActive, true)),
  );
  return found > 0;
}

/**
 * This person has just allowed the bot to write. What could not reach them
 * until now goes out, unless it is out of date.
 */
export async function retryBlocked(
  db: Db,
  telegramId: number,
  now = new Date(),
): Promise<void> {
  await db.execute(sql`
    update telegram_messages m
    set status = 'pending', error = null, finished_at = null,
      next_attempt_at = ${now.toISOString()}
    from orders o left join customers c on c.id = o.customer_id
    where o.id = m.order_id and m.status = 'failed'
      and m.error in ('blocked', 'chat_not_found')
      and case
        when m.kind::text like 'admin%' then m.admin_id in
          (select a.id from admins a where a.telegram_id = ${telegramId})
        else c.telegram_id = ${telegramId}
      end`);
}

export type FailureCount = {
  toAdmins: boolean;
  error: TelegramFailure | "expired";
  count: number;
};

/** What was given up during the last days, for the admin panel. */
export async function countFailures(
  db: Db,
  since: Date,
): Promise<FailureCount[]> {
  const toAdmins = sql<boolean>`${inArray(telegramMessages.kind, ADMIN_KINDS)}`;
  const rows = await db
    .select({ toAdmins, error: telegramMessages.error, count: count() })
    .from(telegramMessages)
    .where(
      and(
        eq(telegramMessages.status, "failed"),
        // Nobody can do anything about the group of old.
        or(not(toAdmins), isNotNull(telegramMessages.adminId)),
        gte(telegramMessages.finishedAt, since),
      ),
    )
    // By position: as a parameter, the kinds would make it another expression.
    .groupBy(sql`1`, telegramMessages.error)
    .orderBy(sql`count(*) desc`);
  return rows.map((row) => ({
    ...row,
    error: (row.error ?? "expired") as FailureCount["error"],
  }));
}
