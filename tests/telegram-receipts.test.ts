import { eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import * as schema from "@/db/schema";
import { messages } from "@/messages";
import { changeOrderStatus, createOrder } from "@/server/orders";
import { cancelUnpaidOrders, decidePayment } from "@/server/payments";
import { saveCustomer } from "@/server/telegram-customers";
import { visibleLength } from "@/server/telegram-texts";
import {
  documentOf,
  FAKE_GROUP,
  FAKE_TOKEN,
  photoOf,
  type FakeUser,
} from "../scripts/fake-telegram";
import { addAdmin, addProduct, addVariant, only, orderInput } from "./fixtures";
import { orderOf, paymentOf, receiptsOf } from "./payment-fixtures";
import { buttonsOf, openShop, settled } from "./telegram-shop";
import { withCommits, type TestDb } from "./test-db";

// Receipts in the chat: from the photo of a customer to the button of an admin.

vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/server/telegram-pictures", () => ({
  readPicture: async (name: string) => Buffer.from(`picture ${name}`),
}));

const shop = await openShop();
const { api, server, say, send, press, lastTo, sentTo, editsOf } = shop;
const text = messages.telegram.bot;

const EGASI: FakeUser = { id: 501, first_name: "Egasi" };
const SHERIK: FakeUser = { id: 502, first_name: "Sherik" };

// The number of receipts per person is limited, so everybody is new.
let people = 1000;
const newCustomer = (): FakeUser => ({ id: ++people, first_name: "Aziza" });

let log: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  shop.reset();
  log = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  const logged = JSON.stringify(log.mock.calls);
  for (const secret of [FAKE_TOKEN, "+998", "8600", "Chilonzor"]) {
    expect(logged).not.toContain(secret);
  }
  log.mockRestore();
});
afterAll(async () => {
  await getDb().$client.end();
  await api.close();
  vi.unstubAllEnvs();
});

async function connected(db: TestDb, user: FakeUser, name = user.first_name) {
  const admin = await addAdmin(db, `admin-${user.id}`);
  const [row] = await db
    .update(schema.admins)
    .set({ telegramId: user.id, name })
    .where(eq(schema.admins.id, admin.id))
    .returning();
  if (!row) throw new Error("No admin");
  return row;
}

/** An order as the route makes it; the caller wakes the sender. */
async function place(db: TestDb, user: FakeUser | null, overrides = {}) {
  const variant = await addVariant(db);
  const result = await createOrder(
    db,
    orderInput(variant.id, {
      pickupAt: new Date(Date.now() + 86_400_000).toISOString(),
      ...overrides,
    }),
    user
      ? { source: "mini_app", customerId: await saveCustomer(db, user) }
      : { source: "web", customerId: null },
  );
  if (!result.ok) throw new Error(result.error.code);
  const { publicToken } = result.value;
  const [order] = await db
    .select()
    .from(schema.orders)
    .where(eq(schema.orders.publicToken, publicToken));
  if (!order) throw new Error("No order");
  return order;
}

/** The message with the receipt, once it is there. */
async function noticeTo(chat: number, skip = 0) {
  const found = () =>
    sentTo(chat).filter((message) =>
      String(message.text).includes(text.admin.receipt),
    )[skip];
  await vi.waitFor(() => expect(found()).toBeDefined(), 3000);
  const message = found();
  if (!message) throw new Error("No notice");
  return message;
}

const dataOf = (message: { reply_markup?: unknown }) =>
  buttonsOf(message).flatMap(({ callback_data }) => callback_data ?? []);

describe("a customer", () => {
  it("is told how to pay in the first message of a Mini App order", () =>
    withCommits(async (db) => {
      const aziza = newCustomer();
      const order = await place(db, aziza);
      server.wakeSender();
      const message = await lastTo(aziza.id, 1);
      expect(message.photo).toEqual({ upload: "qabul.jpg", size: 13 });
      expect(message.text).toContain(`№\u00a0${order.orderNumber}`);
      expect(message.text).toContain("<code>8600 1234 1234 1234</code>");
      expect(message.text).toContain("NAMUNA EGASI");
      expect(message.text).toContain("100\u00a0000\u00a0so‘m");
      expect(message.text).toMatch(/soat \d\d:\d\d gacha/);
      expect(message.text).not.toContain("Chilonzor");
      expect(buttonsOf(message)).toMatchObject([
        { copy_text: { text: "8600123412341234" } },
        { web_app: { url: `https://shop.test/buyurtma/${order.publicToken}` } },
      ]);
    }));

  it("connects a site order through the payment link, nobody else does", () =>
    withCommits(async (db) => {
      const [aziza, bobur] = [newCustomer(), newCustomer()];
      const order = await place(db, null);
      const link = `/start pay_${order.orderCode}`;
      expect(server.payLink(order.orderCode)).toBeNull();
      await say(aziza, link);
      const message = await lastTo(aziza.id, 1);
      expect(message.text).toContain("<code>8600 1234 1234 1234</code>");
      expect(message.text).toContain(text.linked);
      expect(server.payLink(order.orderCode)).toBe(
        `https://t.me/padarka_fake_bot?start=pay_${order.orderCode}`,
      );
      await say(bobur, link);
      expect((await lastTo(bobur.id, 1)).text).toBe(text.greeting);
      await say(bobur, "/start pay_unknown");
      expect((await lastTo(bobur.id, 2)).text).toBe(text.greeting);
    }));

  it("sends a photo, and it is passed on to the admins and the group", () =>
    withCommits(async (db) => {
      await connected(db, EGASI);
      await connected(db, SHERIK);
      const aziza = newCustomer();
      const order = await place(db, aziza, { note: "Eshik <oldida>" });
      await send(aziza, photoOf("chek"));
      const answer = await lastTo(aziza.id, 2);
      expect(JSON.stringify(sentTo(aziza.id))).toContain("Chek qabul qilindi");
      expect(answer).toBeDefined();
      const receipt = only(await receiptsOf(db, order.id));
      expect(receipt).toMatchObject({
        kind: "photo",
        isDocument: false,
        fileId: "chek-large",
        fileUniqueId: "u-chek-large",
        fileSize: 80_000,
        state: "waiting",
      });

      for (const chat of [EGASI.id, SHERIK.id, FAKE_GROUP]) {
        const notice = await noticeTo(chat);
        expect(notice.photo).toBe("chek-large");
        for (const part of [
          String(order.orderNumber),
          "Test mijoz",
          order.phone,
          "Chilonzor 5, 12-uy, 34-xonadon",
          "Test gul",
          "100\u00a0000",
          "Eshik &lt;oldida&gt;",
        ]) {
          expect(notice.text).toContain(part);
        }
        expect(dataOf(notice)).toEqual([`ok:${receipt.id}`, `no:${receipt.id}`]);
        const open = buttonsOf(notice).at(-1);
        // A Mini App cannot be opened from a group.
        if (chat === FAKE_GROUP) {
          expect(open?.url).toBe(
            `https://shop.test/admin/buyurtmalar/${order.id}`,
          );
        } else {
          expect(open?.web_app?.url).toBe("https://shop.test/admin/telegram");
        }
      }
      await settled();
      // The new order and the receipt, once each.
      for (const chat of [EGASI.id, SHERIK.id, FAKE_GROUP]) {
        expect(sentTo(chat)).toHaveLength(2);
      }
    }));

  it.each([
    ["a PDF", documentOf("a", "application/pdf"), "pdf"],
    ["a picture sent as a file", documentOf("a", "image/png"), "photo"],
  ])("sends %s", (_name, content, kind) =>
    withCommits(async (db) => {
      await connected(db, EGASI);
      const aziza = newCustomer();
      const order = await place(db, aziza);
      await send(aziza, content);
      const notice = await noticeTo(EGASI.id);
      // Telegram sends a file on only as what it was.
      expect(notice.document).toBe("a");
      expect(notice).not.toHaveProperty("photo");
      expect(only(await receiptsOf(db, order.id))).toMatchObject({
        kind,
        isDocument: true,
      });
    }),
  );

  it.each([
    ["a video", documentOf("a", "video/mp4")],
    ["an SVG", documentOf("a", "image/svg+xml")],
    ["a web page", documentOf("a", "text/html")],
    ["more than 20 MB", documentOf("a", "application/pdf", 20 * 1024 ** 2 + 1)],
  ])("cannot send %s", (_name, content) =>
    withCommits(async (db) => {
      const aziza = newCustomer();
      await place(db, aziza);
      await send(aziza, content);
      await vi.waitFor(() =>
        expect(sentTo(aziza.id).at(-1)?.text).toBe(text.receipt.badFile),
      );
      expect(await db.$count(schema.receipts)).toBe(0);
    }),
  );

  it("is asked which order a receipt is for", () =>
    withCommits(async (db) => {
      const [aziza, bobur] = [newCustomer(), newCustomer()];
      const first = await place(db, aziza);
      const second = await place(db, aziza);
      const photo = photoOf("chek");
      await send(aziza, photo);
      const question = await lastTo(aziza.id, 1);
      expect(question.text).toBe(text.receipt.whichOrder);
      expect(question).toHaveProperty("reply_parameters.message_id");
      expect(dataOf(question)).toEqual([`for:${first.id}`, `for:${second.id}`]);
      expect(await db.$count(schema.receipts)).toBe(0);

      const content = { text: "?", reply_to_message: { message_id: 1, ...photo } };
      const choice = `for:${second.id}`;
      expect(await press(bobur, choice, question, content)).toMatchObject({
        text: text.receipt.notNeeded,
      });
      expect(await press(aziza, choice, question)).toMatchObject({
        text: text.receipt.fileLost,
      });
      expect(await db.$count(schema.receipts)).toBe(0);

      await press(aziza, choice, question, content);
      await vi.waitFor(() => expect(editsOf(question)).toHaveLength(1));
      expect(editsOf(question)[0]?.payload.text).toContain(
        String(second.orderNumber),
      );
      expect(await receiptsOf(db, first.id)).toEqual([]);
      expect(only(await receiptsOf(db, second.id)).fileId).toBe("chek-large");

      // Now only one is left that waits for money.
      await send(aziza, photoOf("chek-2"));
      await vi.waitFor(async () =>
        expect(await receiptsOf(db, first.id)).toHaveLength(1),
      );
    }));

  it("gets one answer to an album", () =>
    withCommits(async (db) => {
      const aziza = newCustomer();
      const order = await place(db, aziza);
      await Promise.all(
        [1, 2, 3, 4].map((n) =>
          send(aziza, { ...photoOf(`rasm-${n}`), media_group_id: "77" }),
        ),
      );
      await vi.waitFor(() =>
        expect(JSON.stringify(sentTo(aziza.id))).toContain(text.receipt.album),
      );
      await settled();
      const answers = sentTo(aziza.id).filter(({ text: answer }) =>
        String(answer).includes("Chek qabul qilindi"),
      );
      expect(answers).toHaveLength(1);
      expect(await receiptsOf(db, order.id)).toHaveLength(1);
    }));

  it("without an order is told what to do", () =>
    withCommits(async (db) => {
      await db
        .update(schema.storeSettings)
        .set({ phone: "+998 71 000 00 00" });
      const aziza = newCustomer();
      await send(aziza, photoOf("chek"));
      const answer = await lastTo(aziza.id, 1);
      expect(answer.text).toBe(text.receipt.noOrder("+998 71 000 00 00"));
    }));

  it("cannot send receipts without end", () =>
    withCommits(async (db) => {
      const aziza = newCustomer();
      const order = await place(db, aziza);
      for (let i = 0; i < 14; i++) {
        await send(aziza, photoOf(`chek-${i}`));
        await vi.waitFor(async () =>
          expect(await receiptsOf(db, order.id)).toHaveLength(
            Math.min(i + 1, 10),
          ),
        );
      }
      await settled();
      const refusals = sentTo(aziza.id).filter(
        ({ text: answer }) => answer === text.receipt.tooMany,
      );
      expect(refusals).toHaveLength(1);
      expect(await receiptsOf(db, order.id)).toHaveLength(10);
    }));

  it("hears about every step after that", () =>
    withCommits(async (db) => {
      const admin = await connected(db, EGASI);
      const aziza = newCustomer();
      const order = await place(db, aziza);
      server.wakeSender();
      await lastTo(aziza.id, 1);
      const ids = { orderId: order.id, adminId: admin.id };

      await send(aziza, photoOf("chek"));
      await lastTo(aziza.id, 2);
      const { id: receiptId } = only(await receiptsOf(db, order.id));
      const reason = "Summa <mos> emas";
      await decidePayment(db, ids, { action: "reject", receiptId, reason });
      server.wakeSender();
      const rejected = await lastTo(aziza.id, 3);
      expect(rejected.photo).toEqual({ upload: "bekor.jpg", size: 13 });
      expect(rejected.text).toContain("Summa &lt;mos&gt; emas");
      expect(rejected.text).toContain("<code>8600 1234 1234 1234</code>");
      expect(dataOf(rejected)).toEqual([`again:${order.id}`]);

      // The button to try again, for this customer only.
      expect(
        await press(newCustomer(), `again:${order.id}`, rejected),
      ).toMatchObject({ text: text.receipt.notNeeded });
      await press(aziza, `again:${order.id}`, rejected);
      expect(await lastTo(aziza.id, 4)).toMatchObject({
        reply_markup: { force_reply: true },
      });

      await decidePayment(db, ids, { action: "approve", receiptId: null });
      server.wakeSender();
      const steps = [(await lastTo(aziza.id, 5)).photo];
      let count = 5;
      for (const to of ["on_the_way", "delivered"] as const) {
        await changeOrderStatus(db, { ...ids, to });
        server.wakeSender();
        steps.push((await lastTo(aziza.id, ++count)).photo);
      }
      expect(steps).toMatchObject([
        { upload: "tolov.jpg" },
        { upload: "kuryer.jpg" },
        { upload: "yetkazildi.jpg" },
      ]);
    }));

  it("learns that the order is off, and whether money comes back", () =>
    withCommits(async (db) => {
      const admin = await addAdmin(db);
      const aziza = newCustomer();
      const unpaid = await place(db, aziza);
      await db.update(schema.payments).set({ payBefore: new Date(0) });
      expect(await cancelUnpaidOrders(db)).toBe(1);
      server.wakeSender();
      expect((await lastTo(aziza.id, 1)).text).toContain("To‘lov vaqtida kelmagani");
      expect((await orderOf(db, unpaid.id)).status).toBe("cancelled");

      const paid = await place(db, aziza);
      const ids = { orderId: paid.id, adminId: admin.id };
      await decidePayment(db, ids, { action: "approve", receiptId: null });
      await changeOrderStatus(db, {
        ...ids,
        to: "cancelled",
        reason: "Ichki sabab",
      });
      server.wakeSender();
      const cancelled = await lastTo(aziza.id, 2);
      expect(cancelled.text).toContain("pulingizni do‘kon qaytaradi");
      expect(cancelled.text).not.toContain("Ichki sabab");
    }));
});

describe("an admin", () => {
  /** An order with a receipt that all admins and the group have got. */
  async function waiting(db: TestDb) {
    const egasi = await connected(db, EGASI);
    const sherik = await connected(db, SHERIK);
    const aziza = newCustomer();
    const order = await place(db, aziza);
    await send(aziza, photoOf(`chek-${aziza.id}`));
    const copies = [
      await noticeTo(EGASI.id),
      await noticeTo(SHERIK.id),
      await noticeTo(FAKE_GROUP),
    ] as const;
    const receipt = only(await receiptsOf(db, order.id));
    return { egasi, sherik, aziza, order, receipt, copies };
  }

  /** The buttons are gone from every copy, and this is what it says now. */
  async function closedWith(
    copies: readonly { chat_id: unknown; message_id: number }[],
    result: string,
  ) {
    await vi.waitFor(() => {
      for (const copy of copies) {
        const last = editsOf(copy).at(-1);
        expect(last?.method).toBe("editMessageCaption");
        expect(last?.payload.caption).toContain(result);
        expect(buttonsOf(last?.payload ?? {})).toEqual([]);
      }
    }, 3000);
  }

  it("approves with one press, and the others see who did", () =>
    withCommits(async (db) => {
      const { order, receipt, copies, aziza } = await waiting(db);
      const answer = await press(EGASI, `ok:${receipt.id}`, copies[0]);
      expect(answer.text).toBe(text.admin.done.approved);
      expect((await paymentOf(db, order.id)).status).toBe("paid");
      expect((await orderOf(db, order.id)).status).toBe("confirmed");
      await closedWith(copies, "<b>✅ Tasdiqlandi: Egasi</b>");
      const [closed] = editsOf(copies[0]).slice(-1);
      // The details stay readable.
      expect(closed?.payload.caption).toContain(order.phone);
      await vi.waitFor(() =>
        expect(sentTo(aziza.id).at(-1)?.text).toContain("to‘lov tasdiqlandi"),
      );

      // A late press of the other one changes nothing.
      const calls = api.calls.length;
      const late = await press(SHERIK, `no:${receipt.id}`, copies[1]);
      expect(late).toMatchObject({ show_alert: true });
      expect(late.text).toContain("Tasdiqlandi: Egasi");
      await settled();
      expect(
        api.calls.slice(calls).filter(({ method }) => method.startsWith("send")),
      ).toEqual([]);
      expect(await db.$count(schema.orderStatusHistory)).toBe(2);
    }));

  it("decides once, whoever presses at the same moment", () =>
    withCommits(async (db) => {
      const { order, receipt, copies, aziza } = await waiting(db);
      const answers = await Promise.all([
        press(EGASI, `ok:${receipt.id}`, copies[0]),
        press(EGASI, `ok:${receipt.id}`, copies[0]),
        press(SHERIK, `ok:${receipt.id}`, copies[1]),
        press(SHERIK, `why:${receipt.id}:0`, copies[2]),
      ]);
      const done = Object.values(text.admin.done);
      expect(
        answers.filter(({ text: answer }) => done.some((one) => one === answer)),
      ).toHaveLength(1);
      await vi.waitFor(async () => {
        const left = await db.$count(
          schema.telegramReceiptCopies,
          sql`finished_at is null`,
        );
        expect(left).toBe(0);
      }, 3000);
      await settled();
      expect(await db.$count(schema.receipts)).toBe(1);
      // The first message, the answer to the photo, and one about the decision.
      expect(sentTo(aziza.id)).toHaveLength(3);
      const paid = (await paymentOf(db, order.id)).status === "paid";
      expect((await orderOf(db, order.id)).status).toBe(
        paid ? "confirmed" : "new",
      );
    }));

  it("rejects with a ready reason, or goes back", () =>
    withCommits(async (db) => {
      const { order, receipt, copies, aziza } = await waiting(db);
      const buttons = () => editsOf(copies[0]).at(-1)?.payload ?? {};
      await press(EGASI, `no:${receipt.id}`, copies[0]);
      await vi.waitFor(() =>
        expect(dataOf(buttons())).toEqual([
          `why:${receipt.id}:0`,
          `why:${receipt.id}:1`,
          `why:${receipt.id}:2`,
          `other:${receipt.id}`,
          `back:${receipt.id}`,
        ]),
      );
      await press(EGASI, `back:${receipt.id}`, copies[0]);
      await vi.waitFor(() =>
        expect(dataOf(buttons())).toEqual([
          `ok:${receipt.id}`,
          `no:${receipt.id}`,
        ]),
      );
      expect((await paymentOf(db, order.id)).status).toBe("waiting_approval");

      await press(EGASI, `why:${receipt.id}:2`, copies[0]);
      expect(only(await receiptsOf(db, order.id))).toMatchObject({
        state: "rejected",
        rejectReason: "Pul tushmagan",
      });
      await closedWith(copies, "<b>❌ Rad etildi: Egasi</b>\nSabab: Pul tushmagan");
      await vi.waitFor(() =>
        expect(sentTo(aziza.id).at(-1)?.text).toContain("Pul tushmagan"),
      );
    }));

  it("writes a reason, even after the server has started anew", () =>
    withCommits(async (db) => {
      const { order, receipt, copies, aziza } = await waiting(db);
      await press(EGASI, `other:${receipt.id}`, copies[2]);
      await vi.waitFor(() =>
        expect(sentTo(FAKE_GROUP).at(-1)?.reply_markup).toMatchObject({
          force_reply: true,
          selective: true,
        }),
      );
      const question = sentTo(FAKE_GROUP).at(-1);
      expect(question?.text).toContain(`tg://user?id=${EGASI.id}`);
      await vi.waitFor(async () =>
        expect(await db.$count(schema.telegramReasonQuestions)).toBe(1),
      );
      delete (globalThis as Record<string, unknown>).__padarkaTelegram;

      const reply = (from: FakeUser, reason: string) =>
        say(from, reason, FAKE_GROUP, {
          reply_to_message: {
            message_id: question?.message_id,
            chat: { id: FAKE_GROUP, type: "supergroup" },
            from: { id: 1000000001, is_bot: true, first_name: "Bot" },
            text: "?",
          },
        });
      const before = sentTo(FAKE_GROUP).length;
      // Somebody else in the group, then something that is no reason.
      await reply(newCustomer(), "Menimcha bo‘lmaydi");
      await settled();
      expect(sentTo(FAKE_GROUP)).toHaveLength(before);
      await reply(EGASI, "x".repeat(301));
      expect((await lastTo(FAKE_GROUP, before + 1)).text).toBe(
        text.admin.badReason,
      );
      expect((await paymentOf(db, order.id)).status).toBe("waiting_approval");

      await reply(EGASI, "Chekda <boshqa> karta");
      await closedWith(copies, "Sabab: Chekda &lt;boshqa&gt; karta");
      expect((await lastTo(FAKE_GROUP, before + 2)).text).toContain(
        text.admin.done.rejected,
      );
      await vi.waitFor(() =>
        expect(sentTo(aziza.id).at(-1)?.text).toContain("&lt;boshqa&gt;"),
      );

      await reply(EGASI, "Yana bir sabab");
      expect((await lastTo(FAKE_GROUP, before + 3)).text).toContain(
        "Avval hal qilingan",
      );
    }));

  it("sees a decision from the panel in the chat", () =>
    withCommits(async (db) => {
      const { sherik, order, receipt, copies } = await waiting(db);
      await decidePayment(
        db,
        { orderId: order.id, adminId: sherik.id },
        { action: "approve", receiptId: receipt.id },
      );
      server.wakeSender();
      await closedWith(copies, "Tasdiqlandi: Sherik");
    }));

  it("cannot decide on a receipt that has been replaced", () =>
    withCommits(async (db) => {
      const { order, receipt, copies, aziza } = await waiting(db);
      await send(aziza, photoOf("yangisi"));
      const newer = await noticeTo(EGASI.id, 1);
      expect(newer.photo).toBe("yangisi-large");
      await closedWith(copies, "Mijoz yangi chek yubordi");
      for (const data of [`ok:${receipt.id}`, `why:${receipt.id}:0`]) {
        const answer = await press(EGASI, data, copies[0]);
        expect(answer.text).toContain("Mijoz yangi chek yubordi");
      }
      expect((await paymentOf(db, order.id)).status).toBe("waiting_approval");
      await press(EGASI, dataOf(newer)[0] ?? "", newer);
      expect((await paymentOf(db, order.id)).status).toBe("paid");
    }));

  it("sees that the order was cancelled", () =>
    withCommits(async (db) => {
      const { egasi, order, copies, receipt } = await waiting(db);
      await changeOrderStatus(db, {
        orderId: order.id,
        adminId: egasi.id,
        to: "cancelled",
        reason: "Gul tugadi",
      });
      server.wakeSender();
      await closedWith(copies, "Buyurtma bekor qilindi: Egasi");
      const answer = await press(EGASI, `ok:${receipt.id}`, copies[0]);
      expect(answer.text).toContain("Buyurtma bekor qilindi");
      expect((await paymentOf(db, order.id)).status).toBe("refund_due");
    }));

  it("is warned about a receipt that another order has had", () =>
    withCommits(async (db) => {
      await connected(db, EGASI);
      const [aziza, bobur] = [newCustomer(), newCustomer()];
      const first = await place(db, aziza);
      const second = await place(db, bobur);
      await send(aziza, photoOf("birinchi", "same"));
      await noticeTo(EGASI.id);
      await send(bobur, photoOf("ikkinchi", "same"));
      const notice = await noticeTo(EGASI.id, 1);
      expect(notice.text).toContain(String(second.orderNumber));
      expect(notice.text).toContain(
        text.admin.alsoSentFor(`№\u00a0${first.orderNumber}`),
      );
    }));

  it("gets a long order as a file and a text, with nothing left out", () =>
    withCommits(async (db) => {
      const egasi = await connected(db, EGASI, "&".repeat(60));
      const aziza = newCustomer();
      const { variants } = await addProduct(db, {
        name: "Juda uzun nomli guldasta",
        variants: Array.from({ length: 12 }, (_, index) => ({
          label: `Tur ${index}`,
        })),
      });
      const address = "Uzoq ko‘cha ".repeat(25).trim();
      const order = await place(db, aziza, {
        deliveryAddress: address,
        note: "<".repeat(500),
        items: variants.map(({ id }) => ({ variantId: id, quantity: 1 })),
        total: 1_200_000,
      });
      await send(aziza, photoOf("chek"));
      const notice = await noticeTo(EGASI.id);
      expect(notice).not.toHaveProperty("photo");
      expect(notice.text).toContain(address);
      expect(notice.text).toContain("Tur 0");
      expect(notice.text).toContain("Tur 11");
      expect(dataOf(notice)).toHaveLength(2);
      const file = sentTo(EGASI.id).at(-2);
      expect(file).toMatchObject({ photo: "chek-large", text: undefined });

      const { id: receiptId } = only(await receiptsOf(db, order.id));
      const reason = "&".repeat(300);
      await decidePayment(
        db,
        { orderId: order.id, adminId: egasi.id },
        { action: "reject", receiptId, reason },
      );
      server.wakeSender();
      await vi.waitFor(() => {
        const last = editsOf(notice).at(-1);
        expect(last?.method).toBe("editMessageText");
        expect(last?.payload.text).toContain("&amp;".repeat(300));
        expect(
          visibleLength(String(last?.payload.text)),
        ).toBeLessThanOrEqual(4096);
      });
    }));

  it("still gets the text when Telegram refuses the file", () =>
    withCommits(async (db) => {
      await connected(db, EGASI);
      shop.control.react = ({ method, payload }) =>
        method === "sendPhoto" && payload.photo === "chek-large"
          ? { error_code: 400, description: "Bad Request: wrong file_id" }
          : null;
      const aziza = newCustomer();
      await place(db, aziza);
      await send(aziza, photoOf("chek"));
      await vi.waitFor(() => {
        const notice = sentTo(EGASI.id).at(-1);
        expect(notice).not.toHaveProperty("photo");
        expect(notice?.text).toContain(text.admin.fileRefused);
        expect(dataOf(notice ?? {})).toHaveLength(2);
      });
    }));

  it("loses the buttons later if Telegram is away right now", () =>
    withCommits(async (db) => {
      const { receipt, copies } = await waiting(db);
      shop.control.react = ({ method }) =>
        method === "editMessageCaption" ? "drop" : null;
      await press(EGASI, `ok:${receipt.id}`, copies[0]);
      await vi.waitFor(() => expect(log).toHaveBeenCalled());
      shop.control.react = () => null;
      await vi.waitFor(async () => {
        const rows = await db.select().from(schema.telegramReceiptCopies);
        expect(rows.some(({ attempts }) => attempts > 0)).toBe(true);
      });
      await db
        .update(schema.telegramReceiptCopies)
        .set({ nextAttemptAt: new Date(0) });
      server.wakeSender();
      await closedWith(copies, "Tasdiqlandi: Egasi");
    }));

  it("lists what waits with /tolovlar, and those copies close as well", () =>
    withCommits(async (db) => {
      const { receipt, copies } = await waiting(db);
      for (let i = 0; i < 6; i++) {
        const customer = newCustomer();
        await place(db, customer);
        await send(customer, photoOf(`yana-${i}`));
        await vi.waitFor(async () =>
          expect(await db.$count(schema.receipts)).toBe(i + 2),
        );
      }
      const all = 14;
      await lastTo(EGASI.id, all);
      await say(EGASI, "/tolovlar");
      const last = await lastTo(EGASI.id, all + 6);
      expect(last.text).toBe(text.admin.moreWait(2));
      const listed = sentTo(EGASI.id).slice(all, all + 5);
      expect(dataOf(listed[0] ?? {})).toContain(`ok:${receipt.id}`);
      await settled();
      await press(EGASI, `ok:${receipt.id}`, listed[0] ?? copies[0]);
      await closedWith(
        [...copies, listed[0] ?? copies[0]],
        "Tasdiqlandi: Egasi",
      );
    }));

  it("hears that nothing waits; for others the command does not exist", () =>
    withCommits(async (db) => {
      await connected(db, EGASI);
      await say(EGASI, "/tolovlar");
      expect((await lastTo(EGASI.id, 1)).text).toBe(text.admin.nothingWaits);
      const aziza = newCustomer();
      await say(aziza, "/tolovlar");
      expect((await lastTo(aziza.id, 1)).text).toBe(text.hint);
    }));

  it("is greeted with the panel first", () =>
    withCommits(async (db) => {
      await connected(db, EGASI, "Ali <aka>");
      await say(EGASI, "/start");
      const greeting = await lastTo(EGASI.id, 1);
      expect(greeting.text).toContain("Ali &lt;aka&gt;");
      expect(buttonsOf(greeting).map(({ web_app }) => web_app?.url)).toEqual([
        "https://shop.test/admin/telegram",
        "https://shop.test/",
      ]);
      await vi.waitFor(() =>
        expect(api.calls).toContainEqual({
          method: "setChatMenuButton",
          payload: {
            chat_id: EGASI.id,
            menu_button: {
              type: "web_app",
              text: "Boshqaruv",
              web_app: { url: "https://shop.test/admin/telegram" },
            },
          },
        }),
      );
    }));

  it.each(["disabled", "disconnected"])("loses all of it when %s", (how) =>
    withCommits(async (db) => {
      const { egasi, order, receipt, copies } = await waiting(db);
      await db
        .update(schema.admins)
        .set(how === "disabled" ? { isActive: false } : { telegramId: null })
        .where(eq(schema.admins.id, egasi.id));
      for (const data of ["ok", "no", "other", "back"]) {
        const answer = await press(EGASI, `${data}:${receipt.id}`, copies[0]);
        expect(answer).toMatchObject({
          text: text.admin.strangers,
          show_alert: true,
        });
      }
      const before = sentTo(EGASI.id).length;
      await say(EGASI, "/tolovlar");
      expect((await lastTo(EGASI.id, before + 1)).text).toBe(text.hint);
      expect((await paymentOf(db, order.id)).status).toBe("waiting_approval");

      // What was already in the queue does not go out either.
      const aziza = newCustomer();
      await place(db, aziza);
      await send(aziza, photoOf("keyingi"));
      await noticeTo(SHERIK.id, 1);
      await settled();
      expect(sentTo(EGASI.id)).toHaveLength(before + 1);

      // The buttons come off, but nothing new is told.
      await press(SHERIK, `ok:${receipt.id}`, copies[1]);
      await vi.waitFor(() =>
        expect(editsOf(copies[0]).at(-1)?.method).toBe(
          "editMessageReplyMarkup",
        ),
      );
    }),
  );

  it("is nobody who just says so", () =>
    withCommits(async (db) => {
      const { order, receipt, copies, aziza } = await waiting(db);
      const stranger = { ...newCustomer(), username: "egasi" };
      for (const person of [stranger, aziza]) {
        for (const data of [
          `ok:${receipt.id}`,
          `why:${receipt.id}:0`,
          `other:${receipt.id}`,
        ]) {
          expect(await press(person, data, copies[2])).toMatchObject({
            text: text.admin.strangers,
          });
        }
      }
      // Data can be made up.
      for (const data of ["ok:0", "ok:99999999999", "why:1:9", "x", "ok:"]) {
        await press(EGASI, data, copies[0]);
      }
      expect((await paymentOf(db, order.id)).status).toBe("waiting_approval");
    }));

  it("hears about an order that came while the bot was blocked", () =>
    withCommits(async (db) => {
      await connected(db, EGASI);
      shop.control.react = ({ payload }) =>
        payload.chat_id === EGASI.id
          ? { error_code: 403, description: "Forbidden: bot was blocked" }
          : null;
      const aziza = newCustomer();
      await place(db, aziza);
      await send(aziza, photoOf("chek"));
      await noticeTo(FAKE_GROUP);
      await vi.waitFor(async () =>
        expect(
          await db.$count(schema.telegramMessages, sql`status = 'failed'`),
        ).toBe(2),
      );
      shop.control.react = () => null;
      api.calls.length = 0;
      await say(EGASI, "/start");
      await noticeTo(EGASI.id);
    }));

  it("is not told twice by two servers at once", () =>
    withCommits(async (db) => {
      await connected(db, EGASI);
      await connected(db, SHERIK);
      const { sendDueMessages } = await import("@/server/telegram-outbox");
      const { createSender } = await import("@/server/telegram-send");
      const { getTelegram } = await import("@/server/telegram-config");
      const { takeReceipt } = await import("@/server/payments");
      const telegram = getTelegram();
      if (!telegram) throw new Error("The bot is off");
      for (let i = 0; i < 4; i++) {
        const customer = newCustomer();
        const order = await place(db, customer);
        await takeReceipt(db, {
          orderId: order.id,
          telegramId: customer.id,
          file: {
            kind: "photo",
            isDocument: false,
            fileId: `f-${i}`,
            fileUniqueId: `f-${i}`,
            fileSize: null,
          },
        });
      }
      await Promise.all(
        Array.from({ length: 4 }, () =>
          sendDueMessages(db, createSender(telegram)),
        ),
      );
      for (const chat of [EGASI.id, SHERIK.id, FAKE_GROUP]) {
        const texts = sentTo(chat).map((message) => message.text);
        expect(texts).toHaveLength(8);
        expect(new Set(texts).size).toBe(8);
      }
    }));
});

it("a decision made while the notice is on its way is not forgotten", () =>
  withCommits(async (db) => {
    const admin = await connected(db, EGASI);
    const aziza = newCustomer();
    const order = await place(db, aziza);
    let decided: Promise<unknown> | undefined;
    shop.control.react = ({ method, payload }) => {
      if (method === "sendPhoto" && payload.photo === "chek-large") {
        // The message has left, and nobody knows its number yet.
        decided ??= decidePayment(
          db,
          { orderId: order.id, adminId: admin.id },
          { action: "approve", receiptId: null },
        ).then(async () => {
          const [receipt] = await receiptsOf(db, order.id);
          return decidePayment(
            db,
            { orderId: order.id, adminId: admin.id },
            { action: "approve", receiptId: receipt?.id },
          );
        });
      }
      return null;
    };
    await send(aziza, photoOf("chek"));
    const notice = await noticeTo(EGASI.id);
    await decided;
    server.wakeSender();
    await vi.waitFor(() =>
      expect(editsOf(notice).at(-1)?.payload.caption).toContain("Tasdiqlandi"),
    );
  }));
