import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import * as schema from "@/db/schema";
import { getAdminOrder, listAdminOrders } from "@/server/admin-orders";
import {
  changeOrderStatus,
  createOrder,
  getPublicOrder,
} from "@/server/orders";
import {
  cancelUnpaidOrders,
  decidePayment,
  listAdminPayments,
  listPayableOrders,
  takeReceipt,
} from "@/server/payments";
import { saveSettings } from "@/server/shop";
import { untilBlocked } from "./admin-fixtures";
import {
  addAdmin,
  addVariant,
  GUEST,
  NOW,
  only,
  orderInput,
  stockOf,
} from "./fixtures";
import {
  after,
  AZIZA,
  BOBUR,
  orderOf,
  paymentOf,
  placeFrom,
  receiptFile,
  receiptsOf,
  sendReceipt,
  TELEGRAM,
} from "./payment-fixtures";
import { withCommits, withRollback, type TestDb } from "./test-db";

const decide = (
  db: TestDb,
  orderId: number,
  adminId: number,
  input: unknown,
  now = NOW,
) => decidePayment(db, { orderId, adminId }, input, now, TELEGRAM);

const cancel = (db: TestDb, orderId: number, adminId: number) =>
  changeOrderStatus(
    db,
    { orderId, adminId, to: "cancelled", reason: "Sabab" },
    NOW,
    TELEGRAM,
  );

const kinds = async (db: TestDb) =>
  (
    await db
      .select({ kind: schema.telegramMessages.kind })
      .from(schema.telegramMessages)
      .orderBy(schema.telegramMessages.id)
  ).map(({ kind }) => kind);

const failure = (code: string, details = {}) => ({
  ok: false,
  error: { code, ...details },
});
const success = (payment: string) => ({ ok: true, value: { payment } });

describe("the payment of an order", () => {
  it("is made with it, with two hours to pay", () =>
    withRollback(async (db) => {
      const order = await placeFrom(db);
      expect(await paymentOf(db, order.id)).toMatchObject({
        provider: "card_p2p",
        status: "pending",
        amount: 100_000,
        payBefore: after(120),
        paidAt: null,
      });
      expect(await getPublicOrder(db, order.publicToken)).toMatchObject({
        payment: "pending",
        payBefore: after(120),
        rejectReason: null,
      });
    }));

  it("has no time limit when nobody was told where to pay", () =>
    withRollback(async (db) => {
      const withoutBot = await placeFrom(db, AZIZA, null);
      await db.update(schema.storeSettings).set({ cardNumber: null });
      const withoutCard = await placeFrom(db, AZIZA);
      for (const { id } of [withoutBot, withoutCard]) {
        expect((await paymentOf(db, id)).payBefore).toBeNull();
      }
      expect(await cancelUnpaidOrders(db, after(10_000), TELEGRAM)).toBe(0);
    }));
});

describe("receipts", () => {
  it("are taken for the customer's own unpaid order", () =>
    withRollback(async (db) => {
      const order = await placeFrom(db);
      const file = receiptFile({ kind: "pdf", isDocument: true });
      const receipt = await sendReceipt(db, order.id, { file });
      expect(receipt).toMatchObject({ ...file, state: "waiting" });
      expect((await paymentOf(db, order.id)).status).toBe("waiting_approval");
      expect((await orderOf(db, order.id)).status).toBe("new");
      expect(await getPublicOrder(db, order.publicToken)).toMatchObject({
        payment: "waiting_approval",
        payBefore: null,
      });
    }));

  it("are refused for all others, which look the same", () =>
    withRollback(async (db) => {
      const { id: adminId } = await addAdmin(db);
      const order = await placeFrom(db);
      const paid = await placeFrom(db);
      await decide(db, paid.id, adminId, { action: "approve", receiptId: null });
      const cancelled = await placeFrom(db);
      await cancel(db, cancelled.id, adminId);
      const send = (orderId: number, telegramId = AZIZA.id) =>
        takeReceipt(
          db,
          { orderId, telegramId, file: receiptFile() },
          NOW,
          TELEGRAM,
        );
      for (const refused of [
        await send(order.id, BOBUR.id),
        await send(paid.id),
        await send(cancelled.id),
        await send(0),
      ]) {
        expect(refused).toEqual(failure("receipt_not_needed"));
      }
      expect(await db.$count(schema.receipts)).toBe(0);
      expect(
        (await listPayableOrders(db, AZIZA.id)).map(({ id }) => id),
      ).toEqual([order.id]);
      expect(await listPayableOrders(db, BOBUR.id)).toEqual([]);
    }));

  it("count once when the same file comes twice", () =>
    withRollback(async (db) => {
      const order = await placeFrom(db);
      const file = receiptFile();
      await sendReceipt(db, order.id, { file });
      await sendReceipt(db, order.id, { file });
      expect(await receiptsOf(db, order.id)).toHaveLength(1);
    }));

  it("take the place of one that waits, which can no longer be decided", () =>
    withRollback(async (db) => {
      const { id: adminId } = await addAdmin(db);
      const order = await placeFrom(db);
      const first = await sendReceipt(db, order.id);
      const second = await sendReceipt(db, order.id);
      expect(await receiptsOf(db, order.id)).toMatchObject([
        { id: first.id, state: "replaced" },
        { id: second.id, state: "waiting" },
      ]);
      for (const input of [
        { action: "approve", receiptId: first.id },
        { action: "approve", receiptId: null },
        { action: "reject", receiptId: first.id, reason: "Sabab" },
      ]) {
        expect(await decide(db, order.id, adminId, input)).toEqual(
          failure("receipt_changed"),
        );
      }
      expect(
        await decide(db, order.id, adminId, {
          action: "approve",
          receiptId: second.id,
        }),
      ).toEqual(success("paid"));
      expect((await getAdminOrder(db, order.id))?.receipts).toMatchObject([
        { id: second.id, state: "approved", decidedBy: "Test admin" },
        {
          id: first.id,
          state: "rejected",
          decidedBy: null,
          rejectReason: "Mijoz yangi chek yubordi",
        },
      ]);
    }));
});

describe("decisions", () => {
  it("approve: the order is confirmed and the customer told, once", () =>
    withRollback(async (db) => {
      const { id: adminId } = await addAdmin(db);
      const order = await placeFrom(db);
      const receipt = await sendReceipt(db, order.id);
      const approve = { action: "approve", receiptId: receipt.id };
      expect(await decide(db, order.id, adminId, approve)).toEqual(
        success("paid"),
      );
      expect(await orderOf(db, order.id)).toMatchObject({ status: "confirmed" });
      expect(await paymentOf(db, order.id)).toMatchObject({
        status: "paid",
        paidAt: NOW,
      });
      const { history } = (await getAdminOrder(db, order.id)) ?? {};
      expect(history).toMatchObject([
        { status: "new", by: null },
        { status: "confirmed", by: "Test admin" },
      ]);
      const before = await kinds(db);
      expect(before).toEqual(["order_created", "order_confirmed"]);

      for (const again of [
        approve,
        { action: "approve", receiptId: null },
        { action: "reject", receiptId: receipt.id, reason: "Sabab" },
        { action: "refunded" },
      ]) {
        expect(await decide(db, order.id, adminId, again)).toEqual(
          failure("payment_already_decided", { payment: "paid" }),
        );
      }
      expect(await kinds(db)).toEqual(before);
    }));

  it("reject: the customer reads why and gets the time anew", () =>
    withRollback(async (db) => {
      const { id: adminId } = await addAdmin(db);
      const order = await placeFrom(db);
      const receipt = await sendReceipt(db, order.id);
      const reject = {
        action: "reject",
        receiptId: receipt.id,
        reason: " Summa\n mos emas ",
      };
      expect(await decide(db, order.id, adminId, reject, after(90))).toEqual(
        success("pending"),
      );
      expect(await getPublicOrder(db, order.publicToken)).toMatchObject({
        status: "new",
        payment: "pending",
        rejectReason: "Summa mos emas",
        payBefore: after(210),
      });
      expect(await decide(db, order.id, adminId, reject)).toEqual(
        failure("payment_already_decided", { payment: "pending" }),
      );

      // The reason is out of the way as soon as something new is there.
      await sendReceipt(db, order.id);
      expect(await getPublicOrder(db, order.publicToken)).toMatchObject({
        payment: "waiting_approval",
        rejectReason: null,
      });
      expect(await kinds(db)).toEqual(["order_created", "receipt_rejected"]);
    }));

  it("approve without a receipt, also after a rejected one", () =>
    withRollback(async (db) => {
      const { id: adminId } = await addAdmin(db);
      const order = await placeFrom(db);
      const { id: receiptId } = await sendReceipt(db, order.id);
      const reason = "Pul tushmagan";
      await decide(db, order.id, adminId, { action: "reject", receiptId, reason });
      expect(
        await decide(db, order.id, adminId, {
          action: "approve",
          receiptId: null,
        }),
      ).toEqual(success("paid"));
      expect((await orderOf(db, order.id)).status).toBe("confirmed");
    }));

  it("explain what is wrong with the request", () =>
    withRollback(async (db) => {
      const { id: adminId } = await addAdmin(db);
      const order = await placeFrom(db);
      const { id: receiptId } = await sendReceipt(db, order.id);
      for (const input of [
        null,
        [],
        {},
        { action: "paid" },
        { action: "approve" },
        { action: "approve", receiptId: "1" },
        { action: "reject", receiptId: null, reason: "Sabab" },
      ]) {
        expect(await decide(db, order.id, adminId, input)).toMatchObject(
          failure("invalid_input"),
        );
      }
      for (const reason of [undefined, "", " \n ", 5, "x".repeat(301)]) {
        const input = { action: "reject", receiptId, reason };
        expect(await decide(db, order.id, adminId, input)).toEqual(
          failure("invalid_reject_reason"),
        );
      }
      const approve = { action: "approve", receiptId };
      expect(await decide(db, 0, adminId, approve)).toEqual(
        failure("order_not_found"),
      );
      expect((await paymentOf(db, order.id)).status).toBe("waiting_approval");
    }));

  it("also mark the payment of an order that was confirmed by phone", () =>
    withRollback(async (db) => {
      const { id: adminId } = await addAdmin(db);
      const order = await placeFrom(db);
      // As the migration has left it.
      await db.update(schema.orders).set({ status: "confirmed" });
      const approve = { action: "approve", receiptId: null };
      expect(await decide(db, order.id, adminId, approve)).toEqual(
        success("paid"),
      );
      expect(await db.$count(schema.orderStatusHistory)).toBe(1);
    }));
});

describe("cancelling", () => {
  it.each([
    ["nothing was sent", "pending"],
    ["a receipt waits", "refund_due"],
    ["it was paid", "refund_due"],
  ])("when %s: %s", (when, expected) =>
    withRollback(async (db) => {
      const { id: adminId } = await addAdmin(db);
      const order = await placeFrom(db);
      const receipt =
        when === "nothing was sent" ? null : await sendReceipt(db, order.id);
      if (when === "it was paid") {
        const approve = { action: "approve", receiptId: receipt?.id };
        await decide(db, order.id, adminId, approve);
      }
      expect(await cancel(db, order.id, adminId)).toMatchObject({ ok: true });
      expect((await paymentOf(db, order.id)).status).toBe(expected);
      expect(await stockOf(db, order.variantId)).toBe(5);

      const approve = { action: "approve", receiptId: receipt?.id ?? null };
      expect(await decide(db, order.id, adminId, approve)).toEqual(
        failure("payment_already_decided", { payment: expected }),
      );
      const refunded = await decide(db, order.id, adminId, {
        action: "refunded",
      });
      if (expected === "pending") {
        expect(refunded.ok).toBe(false);
        return;
      }
      expect(refunded).toEqual(success("refunded"));
      expect(await paymentOf(db, order.id)).toMatchObject({
        status: "refunded",
        refundedAt: NOW,
        refundedByAdminId: adminId,
      });
      expect(
        (await decide(db, order.id, adminId, { action: "refunded" })).ok,
      ).toBe(false);
    }),
  );

  it("closes the receipt that nobody has looked at", () =>
    withRollback(async (db) => {
      const { id: adminId } = await addAdmin(db);
      const order = await placeFrom(db);
      await sendReceipt(db, order.id);
      await cancel(db, order.id, adminId);
      expect((await getAdminOrder(db, order.id))?.receipts).toMatchObject([
        {
          state: "rejected",
          rejectReason: "Buyurtma bekor qilindi",
          decidedBy: "Test admin",
        },
      ]);
    }));
});

describe("orders that nobody pays for", () => {
  it("are cancelled when their time is over, not before", () =>
    withRollback(async (db) => {
      const order = await placeFrom(db);
      expect(await cancelUnpaidOrders(db, after(119.9), TELEGRAM)).toBe(0);
      expect(await cancelUnpaidOrders(db, after(120), TELEGRAM)).toBe(1);
      expect(await cancelUnpaidOrders(db, after(121), TELEGRAM)).toBe(0);
      expect(await stockOf(db, order.variantId)).toBe(5);
      expect(await getAdminOrder(db, order.id)).toMatchObject({
        status: "cancelled",
        cancelReason: "To‘lov vaqtida kelmadi",
        payment: "pending",
        history: [
          { status: "new", by: null },
          { status: "cancelled", by: null },
        ],
      });
      expect(await kinds(db)).toEqual(["order_created", "order_cancelled"]);
    }));

  it("stay while a receipt waits, and get new time after a rejection", () =>
    withRollback(async (db) => {
      const { id: adminId } = await addAdmin(db);
      const order = await placeFrom(db);
      // Late, but nobody has cancelled the order yet.
      const { id: receiptId } = await sendReceipt(db, order.id, {
        now: after(125),
      });
      expect(await cancelUnpaidOrders(db, after(1000), TELEGRAM)).toBe(0);
      await decide(
        db,
        order.id,
        adminId,
        { action: "reject", receiptId, reason: "Sabab" },
        after(1000),
      );
      expect(await cancelUnpaidOrders(db, after(1119), TELEGRAM)).toBe(0);
      expect(await cancelUnpaidOrders(db, after(1120), TELEGRAM)).toBe(1);
    }));

  it("leave paid and confirmed ones alone", () =>
    withRollback(async (db) => {
      const { id: adminId } = await addAdmin(db);
      const order = await placeFrom(db);
      const approve = { action: "approve", receiptId: null };
      await decide(db, order.id, adminId, approve);
      expect(await cancelUnpaidOrders(db, after(10_000), TELEGRAM)).toBe(0);
    }));
});

describe("at the same moment", () => {
  const ROUNDS = 6;
  const codes = (results: { ok: boolean; error?: { code: string } }[]) =>
    results.map((result) => (result.ok ? "ok" : result.error?.code)).sort();

  it("two admins decide once", () =>
    withCommits(async (db) => {
      const admins = [await addAdmin(db, "bir"), await addAdmin(db, "ikki")];
      for (let round = 0; round < ROUNDS; round++) {
        const order = await placeFrom(db);
        const { id: receiptId } = await sendReceipt(db, order.id);
        const results = await Promise.all(
          admins.flatMap(({ id }) => [
            decide(db, order.id, id, { action: "approve", receiptId }),
            decide(db, order.id, id, {
              action: "reject",
              receiptId,
              reason: "Sabab",
            }),
          ]),
        );
        const again = "payment_already_decided";
        expect(codes(results)).toEqual(["ok", again, again, again]);
        const { status } = await paymentOf(db, order.id);
        const [receipt] = await receiptsOf(db, order.id);
        expect([status, receipt?.state]).toEqual(
          status === "paid" ? ["paid", "approved"] : ["pending", "rejected"],
        );
        expect((await orderOf(db, order.id)).status).toBe(
          status === "paid" ? "confirmed" : "new",
        );
        const told = await db.$count(
          schema.telegramMessages,
          eq(schema.telegramMessages.orderId, order.id),
        );
        // About the order and about the one decision.
        expect(told).toBe(2);
      }
    }));

  it("approving and cancelling never lose the money", () =>
    withCommits(async (db) => {
      const { id: adminId } = await addAdmin(db);
      for (let round = 0; round < ROUNDS; round++) {
        const order = await placeFrom(db);
        const { id: receiptId } = await sendReceipt(db, order.id);
        const [, cancelled] = await Promise.all([
          decide(db, order.id, adminId, { action: "approve", receiptId }),
          cancel(db, order.id, adminId),
        ]);
        expect(cancelled.ok).toBe(true);
        expect((await orderOf(db, order.id)).status).toBe("cancelled");
        expect((await paymentOf(db, order.id)).status).toBe("refund_due");
        expect(await stockOf(db, order.variantId)).toBe(5);
      }
    }));

  it("a receipt either saves the order or comes too late", () =>
    withCommits(async (db) => {
      for (let round = 0; round < ROUNDS; round++) {
        const order = await placeFrom(db);
        const [receipt, cancelled] = await Promise.all([
          takeReceipt(
            db,
            { orderId: order.id, telegramId: AZIZA.id, file: receiptFile() },
            after(120),
            TELEGRAM,
          ),
          cancelUnpaidOrders(db, after(120), TELEGRAM),
        ]);
        expect(cancelled).toBe(receipt.ok ? 0 : 1);
        expect((await orderOf(db, order.id)).status).toBe(
          receipt.ok ? "new" : "cancelled",
        );
        expect((await paymentOf(db, order.id)).status).toBe(
          receipt.ok ? "waiting_approval" : "pending",
        );
        expect(await db.$count(schema.receipts)).toBe(receipt.ok ? 1 : 0);
        await db.delete(schema.receipts);
      }
    }));

  it("several receipts leave one that waits", () =>
    withCommits(async (db) => {
      const order = await placeFrom(db);
      await Promise.all(
        Array.from({ length: 6 }, () => sendReceipt(db, order.id)),
      );
      const states = (await receiptsOf(db, order.id)).map(({ state }) => state);
      expect(states.filter((state) => state === "waiting")).toHaveLength(1);
      expect(states.filter((state) => state === "replaced")).toHaveLength(5);
    }));

  it("an order waits for a new delivery price that is being saved", () =>
    withCommits(async (db) => {
      const variant = await addVariant(db);
      let placed: ReturnType<typeof createOrder> | undefined;
      await db.transaction(async (tx) => {
        await tx.update(schema.storeSettings).set({ deliveryPrice: 20_000 });
        placed = createOrder(db, orderInput(variant.id), GUEST, NOW, TELEGRAM);
        await untilBlocked(db);
      });
      expect(await placed).toEqual(failure("total_changed", { total: 120_000 }));
    }));

  it("a new delivery price waits for the order that is being made", () =>
    withCommits(async (db) => {
      const variant = await addVariant(db);
      const day = { open: "00:00", close: "00:00" };
      const workingHours = Object.fromEntries(
        ["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((name) => [
          name,
          day,
        ]),
      );
      const [order, saved] = await Promise.all([
        createOrder(db, orderInput(variant.id), GUEST, NOW, TELEGRAM),
        saveSettings(db, {
          phone: "901234567",
          workingHours,
          deliveryPrice: 20_000,
          cardNumber: null,
          cardHolder: null,
        }),
      ]);
      expect(saved.ok).toBe(true);
      const [row] = await db.select().from(schema.orders);
      // Whichever was first, the customer pays what was shown.
      if (order.ok) expect(row).toMatchObject({ total: 100_000, deliveryPrice: null });
      else expect(order.error).toEqual({ code: "total_changed", total: 120_000 });
    }));
});

describe("the payments page", () => {
  it("puts waiting ones first, the longest waiting on top", () =>
    withRollback(async (db) => {
      const { id: adminId } = await addAdmin(db);
      const pending = await placeFrom(db);
      const late = await placeFrom(db);
      const early = await placeFrom(db);
      const paid = await placeFrom(db);
      const unpaid = await placeFrom(db);
      const refund = await placeFrom(db);
      await sendReceipt(db, early.id, { now: after(1) });
      await sendReceipt(db, late.id, { now: after(2) });
      for (const { id } of [paid, refund]) {
        await decide(db, id, adminId, { action: "approve", receiptId: null });
      }
      await cancel(db, refund.id, adminId);
      // Has nothing to do with money.
      await cancel(db, unpaid.id, adminId);

      const list = async (query = {}) =>
        (await listAdminPayments(db, query)).items.map((row) => row.orderId);
      expect(await list()).toEqual([
        early.id,
        late.id,
        refund.id,
        paid.id,
        pending.id,
      ]);
      expect(await list({ state: "waiting_approval" })).toEqual([
        early.id,
        late.id,
      ]);
      expect(await list({ state: "refund_due" })).toEqual([refund.id]);
      expect(await list({ state: "refunded" })).toEqual([]);
      expect(await listAdminPayments(db, { state: "pending" })).toEqual({
        items: [
          {
            orderId: pending.id,
            orderNumber: pending.orderNumber,
            customerName: "Test mijoz",
            phone: pending.phone,
            total: 100_000,
            createdAt: expect.any(Date),
            state: "pending",
            receipt: null,
          },
        ],
        total: 1,
        page: 1,
        pageCount: 1,
        counts: {
          pending: 1,
          waiting_approval: 2,
          paid: 1,
          refund_due: 1,
          refunded: 0,
        },
      });
      expect((await listAdminOrders(db, { status: "new" })).items).toMatchObject(
        [
          { payment: "pending" },
          { payment: "waiting_approval" },
          { payment: "waiting_approval" },
        ],
      );
    }));

  it("shows the latest receipt and where else the same file was sent", () =>
    withRollback(async (db) => {
      const first = await placeFrom(db);
      const second = await placeFrom(db, BOBUR);
      const file = receiptFile();
      await sendReceipt(db, first.id, { file });
      await sendReceipt(db, second.id, {
        user: BOBUR,
        file: { ...file, fileId: "another-id" },
        now: after(1),
      });
      const { items } = await listAdminPayments(db);
      expect(items.map(({ receipt }) => receipt?.alsoSentFor)).toEqual([
        [second.orderNumber],
        [first.orderNumber],
      ]);
      const newest = await sendReceipt(db, first.id, { now: after(5) });
      const row = (await listAdminPayments(db)).items.at(-1);
      expect(row?.receipt).toEqual({
        id: newest.id,
        kind: "photo",
        sentAt: after(5),
        state: "waiting",
        decidedBy: null,
        decidedAt: null,
        rejectReason: null,
        alsoSentFor: [],
      });
    }));

  it("has twenty on a page", () =>
    withRollback(async (db) => {
      for (let i = 0; i < 21; i++) {
        await placeFrom(db, AZIZA, TELEGRAM);
      }
      const second = await listAdminPayments(db, { page: 9 });
      expect(second).toMatchObject({ total: 21, page: 2, pageCount: 2 });
      expect(only(second.items)).toBeDefined();
    }));
});
