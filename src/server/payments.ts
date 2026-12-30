import { and, asc, count, desc, eq, inArray, lte, not, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import {
  customers,
  orders,
  payments,
  paymentStatus,
  receiptKind,
  receipts,
} from "@/db/schema";
import { messages } from "@/messages";
import type { AdminPaymentPage, PaymentState } from "./admin-types";
import { invalidPaths, rowId, singleLine, type InvalidInput } from "./input";
import { moveOrder } from "./order-moves";
import { getPaymentCard } from "./payment-card";
import { receiptsByOrder } from "./receipts";
import { fail, ok, type Result } from "./result";
import { pageNumber } from "./search";
import { getTelegram, type Telegram } from "./telegram-config";
import { queueLocation, queueMessages } from "./telegram-outbox";

export { getPaymentCard, type PaymentCard } from "./payment-card";

// Transfers to the shop's card. Everything that changes a payment first locks
// the row of its order, then the payment, the receipts and the variants. So of
// two decisions at the same moment one is made, and the other sees it.

const PAGE_SIZE = 20;
const PAY_TIME = 2 * 60 * 60 * 1000;

/**
 * Null when the customer was not told where to pay, or has no bot to send the
 * receipt to: an order is not cancelled for what its customer could not do.
 */
async function payDeadline(tx: Db, telegram: Telegram | null, now: Date) {
  const canPay = telegram !== null && (await getPaymentCard(tx)) !== null;
  return canPay ? new Date(now.getTime() + PAY_TIME) : null;
}

/** Call it in the transaction that creates the order. */
export async function createPayment(
  tx: Db,
  order: { id: number; total: number },
  now: Date,
  telegram: Telegram | null,
): Promise<void> {
  await tx.insert(payments).values({
    orderId: order.id,
    provider: "card_p2p",
    amount: order.total,
    payBefore: await payDeadline(tx, telegram, now),
  });
}

/* Receipts from customers */

export type ReceiptFile = {
  kind: (typeof receiptKind.enumValues)[number];
  isDocument: boolean;
  fileId: string;
  fileUniqueId: string;
  fileSize: number | null;
};

const OPEN: PaymentState[] = ["pending", "waiting_approval"];

/** The orders that a receipt from this Telegram account can be for. */
export async function listPayableOrders(db: Db, telegramId: number) {
  return db
    .select({
      id: orders.id,
      orderNumber: orders.orderNumber,
      total: orders.total,
      payment: payments.status,
    })
    .from(orders)
    .innerJoin(customers, eq(customers.id, orders.customerId))
    .innerJoin(payments, eq(payments.orderId, orders.id))
    .where(
      and(
        eq(customers.telegramId, telegramId),
        eq(orders.status, "new"),
        inArray(payments.status, OPEN),
      ),
    )
    .orderBy(asc(orders.id));
}

/**
 * Takes a receipt in and tells the admins. It takes the place of one that still
 * waits. An order that is not this customer's looks like one that needs none.
 */
export async function takeReceipt(
  db: Db,
  { orderId, telegramId, file }: {
    orderId: number;
    telegramId: number;
    file: ReceiptFile;
  },
  now = new Date(),
  telegram = getTelegram(),
): Promise<Result<{ orderNumber: number }, { code: "receipt_not_needed" }>> {
  return db.transaction(async (tx) => {
    const [order] = await tx
      .select({
        id: orders.id,
        orderNumber: orders.orderNumber,
        status: orders.status,
        customerId: orders.customerId,
      })
      .from(orders)
      .innerJoin(customers, eq(customers.id, orders.customerId))
      .where(and(eq(orders.id, orderId), eq(customers.telegramId, telegramId)))
      .for("update", { of: orders });
    if (!order || order.status !== "new") {
      return fail({ code: "receipt_not_needed" });
    }
    const payment = await lockPayment(tx, orderId);
    if (!OPEN.includes(payment.status)) {
      return fail({ code: "receipt_not_needed" });
    }

    const waiting = await findWaiting(tx, orderId);
    // Sent twice, or the same update has come twice.
    if (waiting?.fileUniqueId === file.fileUniqueId) {
      return ok({ orderNumber: order.orderNumber });
    }
    if (waiting) {
      await tx
        .update(receipts)
        .set({ state: "replaced", decidedAt: now })
        .where(eq(receipts.id, waiting.id));
    }
    const [receipt] = await tx
      .insert(receipts)
      .values({ orderId, ...file, createdAt: now })
      .returning({ id: receipts.id });
    if (!receipt) throw new Error("The receipt was not saved");
    await tx
      .update(payments)
      .set({ status: "waiting_approval" })
      .where(eq(payments.orderId, orderId));
    await queueMessages(
      tx,
      telegram,
      {
        orderId,
        customerId: order.customerId,
        admins: "admin_receipt",
        receiptId: receipt.id,
      },
      now,
    );
    return ok({ orderNumber: order.orderNumber });
  });
}

async function lockPayment(tx: Db, orderId: number) {
  const [payment] = await tx
    .select({ status: payments.status, payBefore: payments.payBefore })
    .from(payments)
    .where(eq(payments.orderId, orderId))
    .for("update");
  if (!payment) throw new Error(`Order ${orderId} has no payment`);
  return payment;
}

async function findWaiting(tx: Db, orderId: number) {
  const [waiting] = await tx
    .select({ id: receipts.id, fileUniqueId: receipts.fileUniqueId })
    .from(receipts)
    .where(and(eq(receipts.orderId, orderId), eq(receipts.state, "waiting")));
  return waiting;
}

/* Decisions of admins */

const rejectReason = singleLine(1, 300);

const decisionInput = z.discriminatedUnion("action", [
  z.object({ action: z.literal("approve"), receiptId: rowId.nullable() }),
  z.object({
    action: z.literal("reject"),
    receiptId: rowId,
    // A missing reason is a bad reason, which is refused below.
    reason: z.string().catch(""),
  }),
  z.object({ action: z.literal("refunded") }),
]);

export type PaymentDecisionError =
  | InvalidInput
  | { code: "invalid_reject_reason" }
  | { code: "order_not_found" }
  /** `payment` is what it has become. */
  | { code: "payment_already_decided"; payment: PaymentState }
  /** Another receipt has come than the one the admin was looking at. */
  | { code: "receipt_changed" };

/** From the panel and from the chat alike. The first decision counts. */
export async function decidePayment(
  db: Db,
  { orderId, adminId }: { orderId: number; adminId: number },
  input: unknown,
  now = new Date(),
  telegram = getTelegram(),
): Promise<Result<{ payment: PaymentState }, PaymentDecisionError>> {
  const parsed = decisionInput.safeParse(input);
  if (!parsed.success) return fail(invalidPaths(parsed.error));
  const decision = parsed.data;
  let reason = "";
  if (decision.action === "reject") {
    const checked = rejectReason.safeParse(decision.reason);
    if (!checked.success) return fail({ code: "invalid_reject_reason" });
    reason = checked.data;
  }

  return db.transaction(async (tx) => {
    const [order] = await tx
      .select({
        id: orders.id,
        status: orders.status,
        customerId: orders.customerId,
        locationVersion: orders.locationVersion,
      })
      .from(orders)
      .where(eq(orders.id, orderId))
      .for("update");
    if (!order) return fail({ code: "order_not_found" });
    const { status } = await lockPayment(tx, orderId);
    const alreadyDecided = fail({
      code: "payment_already_decided",
      payment: status,
    });
    const set = async (values: Partial<typeof payments.$inferInsert>) => {
      await tx
        .update(payments)
        .set(values)
        .where(eq(payments.orderId, orderId));
    };

    if (decision.action === "refunded") {
      if (status !== "refund_due") return alreadyDecided;
      await set({
        status: "refunded",
        refundedAt: now,
        refundedByAdminId: adminId,
      });
      return ok({ payment: "refunded" });
    }

    if (!OPEN.includes(status) || order.status === "cancelled") {
      return alreadyDecided;
    }
    const waiting = await findWaiting(tx, orderId);
    if ((waiting?.id ?? null) !== decision.receiptId) {
      // Without a waiting one, the receipt they mean has been decided on.
      return waiting ? fail({ code: "receipt_changed" }) : alreadyDecided;
    }
    const decided = { decidedAt: now, decidedByAdminId: adminId };

    if (decision.action === "reject") {
      await set({
        status: "pending",
        payBefore: await payDeadline(tx, telegram, now),
      });
      await tx
        .update(receipts)
        .set({ ...decided, state: "rejected", rejectReason: reason })
        .where(eq(receipts.id, decision.receiptId));
      await queueMessages(
        tx,
        telegram,
        {
          orderId,
          customerId: order.customerId,
          customer: "receipt_rejected",
          receiptId: decision.receiptId,
        },
        now,
      );
      return ok({ payment: "pending" });
    }

    await set({ status: "paid", paidAt: now });
    if (waiting) {
      await tx
        .update(receipts)
        .set({ ...decided, state: "approved" })
        .where(eq(receipts.id, waiting.id));
    }
    // Orders from before card payments may have been confirmed by phone.
    if (order.status === "new") {
      await moveOrder(tx, order, "confirmed", { adminId }, now, telegram);
    }
    await queueMessages(
      tx,
      telegram,
      { orderId, customerId: order.customerId, admins: "admin_paid" },
      now,
    );
    await queueLocation(tx, telegram, order, now);
    return ok({ payment: "paid" });
  });
}

/* Orders that nobody pays for */

/** Cancels the orders whose time to pay is over. Returns how many. */
export async function cancelUnpaidOrders(
  db: Db,
  now = new Date(),
  telegram = getTelegram(),
): Promise<number> {
  const overdue = await db
    .select({ id: orders.id })
    .from(orders)
    .innerJoin(payments, eq(payments.orderId, orders.id))
    .where(
      and(
        eq(orders.status, "new"),
        eq(payments.status, "pending"),
        lte(payments.payBefore, now),
      ),
    )
    .orderBy(asc(payments.payBefore), asc(orders.id));

  let cancelled = 0;
  for (const { id } of overdue) {
    const done = await db.transaction(async (tx) => {
      const [order] = await tx
        .select({
          id: orders.id,
          status: orders.status,
          customerId: orders.customerId,
        })
        .from(orders)
        .where(and(eq(orders.id, id), eq(orders.status, "new")))
        .for("update");
      if (!order) return false;
      // A receipt may have come, or a new time been given, just now.
      const { status, payBefore } = await lockPayment(tx, id);
      if (status !== "pending" || !payBefore || payBefore > now) return false;
      await moveOrder(
        tx,
        order,
        "cancelled",
        { adminId: null, cancelReason: messages.telegram.bot.unpaidReason },
        now,
        telegram,
      );
      return true;
    });
    if (done) cancelled++;
  }
  return cancelled;
}

/* The payments page */

/**
 * What the page shows. An order that was cancelled before anybody paid has
 * nothing to do with money, so it is left out.
 */
export async function listAdminPayments(
  db: Db,
  query: { state?: PaymentState; page?: number } = {},
): Promise<AdminPaymentPage> {
  const { state } = query;
  const relevant = not(
    sql`(${orders.status} = 'cancelled' and ${payments.status} = 'pending')`,
  );

  const counts = Object.fromEntries(
    paymentStatus.enumValues.map((value) => [value, 0]),
  ) as Record<PaymentState, number>;
  const countRows = await db
    .select({ state: payments.status, payments: count() })
    .from(payments)
    .innerJoin(orders, eq(orders.id, payments.orderId))
    .where(relevant)
    .groupBy(payments.status);
  for (const row of countRows) counts[row.state] = row.payments;

  const total = state
    ? counts[state]
    : Object.values(counts).reduce((sum, value) => sum + value, 0);
  const pageCount = Math.ceil(total / PAGE_SIZE);
  // The last payment of the last page may just have got another state.
  const page = Math.min(pageNumber(query.page), Math.max(pageCount, 1));

  // Only a waiting payment has a waiting receipt; the others sort as null.
  const waitingSince = sql`(select ${receipts.createdAt} from ${receipts}
    where ${receipts.orderId} = ${payments.orderId}
      and ${receipts.state} = 'waiting')`;
  const rows = await db
    .select({
      orderId: orders.id,
      orderNumber: orders.orderNumber,
      customerName: orders.customerName,
      phone: orders.phone,
      total: orders.total,
      createdAt: orders.createdAt,
      state: payments.status,
    })
    .from(payments)
    .innerJoin(orders, eq(orders.id, payments.orderId))
    .where(and(relevant, state && eq(payments.status, state)))
    .orderBy(
      sql`${waitingSince} asc nulls last`,
      desc(orders.createdAt),
      desc(orders.id),
    )
    .limit(PAGE_SIZE)
    .offset((page - 1) * PAGE_SIZE);

  const sent = await receiptsByOrder(
    db,
    rows.map((row) => row.orderId),
  );
  return {
    items: rows.map((row) => ({
      ...row,
      receipt: sent.get(row.orderId)?.[0] ?? null,
    })),
    total,
    page,
    pageCount,
    counts,
  };
}

/** For the chat: the receipts that have waited longest, and how many there are. */
export async function listWaitingReceipts(
  db: Db,
  limit: number,
): Promise<{ ids: number[]; total: number }> {
  const waiting = eq(receipts.state, "waiting");
  const rows = await db
    .select({ id: receipts.id })
    .from(receipts)
    .where(waiting)
    .orderBy(asc(receipts.createdAt), asc(receipts.id))
    .limit(limit);
  return {
    ids: rows.map(({ id }) => id),
    total: await db.$count(receipts, waiting),
  };
}
