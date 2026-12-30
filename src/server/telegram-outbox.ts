import { and, asc, count, eq, gte, lte, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { telegramMessageKind, telegramMessages } from "@/db/schema";
import type { OrderStatus } from "./orders";
import {
  logTelegramError,
  readFailure,
  type TelegramFailure,
} from "./telegram-api";
import type { Telegram } from "./telegram-config";
import {
  adminMessage,
  customerMessage,
  getMessageOrder,
  type Message,
} from "./telegram-texts";

const SECOND = 1000;
const MINUTE = 60 * SECOND;

/** Longer than a call can take. After it, a crashed sender's row is free. */
const LEASE = MINUTE;
/** Later than this, a message would confuse more than it helps. */
const MAX_AGE = 12 * 60 * MINUTE;
/** The last pause repeats until the message is too old. */
const PAUSES = [20 * SECOND, MINUTE, 5 * MINUTE, 15 * MINUTE, 60 * MINUTE];

type Kind = (typeof telegramMessageKind.enumValues)[number];

/** The status a message tells about. With any other one it is out of date. */
const ABOUT: Record<Kind, OrderStatus> = {
  order_created: "new",
  order_confirmed: "confirmed",
  order_ready: "ready",
  order_cancelled: "cancelled",
  admin_new_order: "new",
};

const CUSTOMER_KIND: Record<OrderStatus, Kind | null> = {
  new: "order_created",
  confirmed: "order_confirmed",
  ready: "order_ready",
  cancelled: "order_cancelled",
  // The customer is standing in the shop.
  picked_up: null,
};

/** Call it in the transaction that gives the order this status. */
export async function queueMessages(
  tx: Db,
  telegram: Telegram | null,
  order: { id: number; status: OrderStatus; customerId: number | null },
  now: Date,
): Promise<void> {
  if (!telegram) return;
  const kinds: Kind[] = [];
  const forCustomer = CUSTOMER_KIND[order.status];
  if (forCustomer && order.customerId !== null) kinds.push(forCustomer);
  if (order.status === "new" && telegram.adminChatId !== null) {
    kinds.push("admin_new_order");
  }
  if (kinds.length === 0) return;
  await tx
    .insert(telegramMessages)
    .values(
      kinds.map((kind) => ({
        orderId: order.id,
        kind,
        nextAttemptAt: now,
        createdAt: now,
      })),
    )
    .onConflictDoNothing();
}

export type Sender = {
  telegram: Telegram;
  send: (chatId: number, message: Message) => Promise<unknown>;
  /** Where the admin group is now, if it has moved. */
  movedGroup: number | null;
};

export type Round = {
  /** Telegram asked for silence until then. */
  pausedUntil?: number;
};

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
    if (!row) return {};
    const call = await deliver(db, sender, row, clock());
    if (!call) continue;
    // The next one would only run into the same trouble; a later round asks.
    if (call.failure === "rate_limited") {
      const pause = (call.retryAfterSeconds ?? 0) * SECOND;
      return { pausedUntil: clock().getTime() + pause };
    }
    if (call.failure === "unreachable" || call.failure === "bad_token") {
      return {};
    }
  }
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

  const order = await getMessageOrder(db, row.orderId);
  const toAdmins = row.kind === "admin_new_order";
  const chatId = toAdmins
    ? (sender.movedGroup ?? sender.telegram.adminChatId)
    : order?.telegramId;
  if (!order || !chatId || order.status !== ABOUT[row.kind]) {
    await close("skipped");
    return null;
  }
  const age = now.getTime() - row.createdAt.getTime();
  if (age > MAX_AGE) {
    await close("failed", (row.error as TelegramFailure | null) ?? "expired");
    return null;
  }

  const { appUrl } = sender.telegram;
  const message = toAdmins
    ? adminMessage(order, appUrl)
    : customerMessage(order, appUrl);
  try {
    try {
      await sender.send(chatId, message);
    } catch (error) {
      const { movedTo } = readFailure(error);
      if (!toAdmins || movedTo === undefined) throw error;
      sender.movedGroup = movedTo;
      await sender.send(movedTo, message);
    }
  } catch (error) {
    const call = readFailure(error);
    logTelegramError(`message ${row.id}`, error);
    const { failure, retryAfterSeconds } = call;
    if (
      failure === "blocked" ||
      failure === "chat_not_found" ||
      failure === "rejected"
    ) {
      await close("failed", failure);
      return call;
    }
    const pause =
      retryAfterSeconds === undefined
        ? (PAUSES[Math.min(row.attempts, PAUSES.length) - 1] ?? MINUTE)
        : retryAfterSeconds * SECOND;
    await update(db, row, {
      error: failure,
      nextAttemptAt: new Date(now.getTime() + pause),
    });
    return call;
  }
  await close("sent");
  return null;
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

/**
 * The customer has just allowed the bot to write. What could not reach them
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
    from orders o join customers c on c.id = o.customer_id
    where o.id = m.order_id and c.telegram_id = ${telegramId}
      and m.kind <> 'admin_new_order' and m.status = 'failed'
      and m.error in ('blocked', 'chat_not_found')`);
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
  const toAdmins = sql<boolean>`${telegramMessages.kind} = 'admin_new_order'`;
  const rows = await db
    .select({ toAdmins, error: telegramMessages.error, count: count() })
    .from(telegramMessages)
    .where(
      and(
        eq(telegramMessages.status, "failed"),
        gte(telegramMessages.finishedAt, since),
      ),
    )
    .groupBy(toAdmins, telegramMessages.error)
    .orderBy(sql`count(*) desc`);
  return rows.map((row) => ({
    ...row,
    error: (row.error ?? "expired") as FailureCount["error"],
  }));
}
