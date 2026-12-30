import {
  and,
  asc,
  count,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
  sql,
} from "drizzle-orm";
import type { Db } from "@/db/client";
import {
  admins,
  receipts,
  telegramMessageKind,
  telegramMessages,
  telegramReceiptCopies,
} from "@/db/schema";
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
/** But a receipt has to be checked for as long as it waits. */
const MAX_RECEIPT_AGE = 7 * 24 * HOUR;
/** The last pause repeats until the message is too old. */
const PAUSES = [20 * SECOND, MINUTE, 5 * MINUTE, 15 * MINUTE, 60 * MINUTE];
/** Buttons that stay on are only ugly: pressing them changes nothing. */
const MAX_EDIT_ATTEMPTS = 16;

type Kind = (typeof telegramMessageKind.enumValues)[number];
export type AdminKind = Extract<Kind, `admin_${string}`>;
export type CustomerKind = Exclude<Kind, AdminKind>;

const ADMIN_KINDS: AdminKind[] = ["admin_new_order", "admin_receipt"];
const isForAdmins = (kind: Kind) => ADMIN_KINDS.some((name) => name === kind);

/** The status a message tells about. With any other one it is out of date. */
const ABOUT: Record<Exclude<Kind, "admin_receipt">, OrderStatus> = {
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
  /** Goes to every connected admin, and to the group if there is one. */
  admins?: AdminKind;
  receiptId?: number;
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
    if (telegram.adminChatId !== null) {
      rows.push({ kind: news.admins, adminId: null });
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
        nextAttemptAt: now,
        createdAt: now,
      })),
    )
    .onConflictDoNothing();
}

export type Sender = {
  telegram: Telegram;
  send: (chatId: number, message: Message) => Promise<SentMessage>;
  /** Changes a message; null leaves its text and only takes the buttons off. */
  edit: (
    chatId: number,
    message: SentMessage,
    html: string | null,
  ) => Promise<unknown>;
  /** Where the admin group is now, if it has moved. */
  movedGroup: number | null;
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
  // Second, so that a receipt decided on while it was being sent is found.
  return closeCopies(db, sender, clock);
}

type Row = typeof telegramMessages.$inferSelect;

async function claim(db: Db, now: Date): Promise<Row | undefined> {
  const due = db
    .select({ id: telegramMessages.id })
    .from(telegramMessages)
    .where(
      and(
        eq(telegramMessages.status, "pending"),
        lte(telegramMessages.nextAttemptAt, now),
      ),
    )
    .orderBy(asc(telegramMessages.nextAttemptAt), asc(telegramMessages.id))
    .limit(1)
    .for("update", { skipLocked: true });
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

  const toAdmins = isForAdmins(row.kind);
  const toGroup = toAdmins && row.adminId === null;
  const order = await getMessageOrder(db, row.orderId);
  const chatId = toGroup
    ? (sender.movedGroup ?? sender.telegram.adminChatId)
    : row.adminId !== null
      ? await adminChat(db, row.adminId)
      : order?.telegramId;
  const message = order && (await compose(db, sender.telegram, row, order));
  if (!chatId || !message) {
    await close("skipped");
    return null;
  }
  const age = now.getTime() - row.createdAt.getTime();
  if (age > (row.kind === "admin_receipt" ? MAX_RECEIPT_AGE : MAX_AGE)) {
    await close("failed", (row.error as TelegramFailure | null) ?? "expired");
    return null;
  }

  let sentTo = chatId;
  let sent: SentMessage;
  try {
    try {
      sent = await sender.send(chatId, message);
    } catch (error) {
      const { movedTo } = readFailure(error);
      if (!toGroup || movedTo === undefined) throw error;
      sender.movedGroup = movedTo;
      sentTo = movedTo;
      sent = await sender.send(movedTo, message);
    }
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
  if (row.kind === "admin_receipt" && row.receiptId !== null) {
    await rememberCopy(db, row.receiptId, sentTo, sent, now);
  }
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

/** Null when something newer has overtaken the message. */
async function compose(
  db: Db,
  telegram: Telegram,
  { kind, receiptId, adminId }: Row,
  order: MessageOrder,
): Promise<Message | null> {
  const toGroup = adminId === null;
  if (kind === "admin_receipt") {
    // Only the receipt itself counts here, whatever else happens to the order.
    const receipt = receiptId && (await getMessageReceipt(db, receiptId));
    if (!receipt || receipt.state !== "waiting") return null;
    return receiptMessage(db, telegram, order, receipt, toGroup);
  }
  if (order.status !== ABOUT[kind]) return null;
  if (kind === "admin_new_order") {
    return adminMessage(order, telegram, { toGroup });
  }
  // By now the customer has sent another receipt.
  if (
    kind === "receipt_rejected" &&
    (order.payment !== "pending" || order.lastReceipt?.id !== receiptId)
  ) {
    return null;
  }
  return customerMessage(order, telegram);
}

/** The receipt itself with everything needed to check it, or its result. */
export async function receiptMessage(
  db: Db,
  telegram: Telegram,
  order: MessageOrder,
  receipt: MessageReceipt,
  toGroup: boolean,
): Promise<Message> {
  const sent = await alsoSentFor(db, [receipt.id]);
  return adminMessage(order, telegram, {
    toGroup,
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

/** Takes the buttons off every copy of the receipts that are decided on. */
async function closeCopies(
  db: Db,
  sender: Sender,
  clock: () => Date,
): Promise<Round> {
  for (;;) {
    const copy = await claimCopy(db, clock());
    if (!copy) return {};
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
  const toGroup = chatId < 0 || chatId === sender.telegram.adminChatId;
  // Somebody who is no admin any more learns nothing new.
  const message =
    order && (toGroup || (await isAdminChat(db, chatId)))
      ? await receiptMessage(db, sender.telegram, order, receipt, toGroup)
      : null;

  let failed: FailedCall | null = null;
  try {
    const sent = { messageId, isCaption };
    await sender.edit(chatId, sent, message?.html ?? null);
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
