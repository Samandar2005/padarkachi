import { eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import * as schema from "@/db/schema";
import { messages } from "@/messages";
import { setOrderLocation } from "@/server/order-location";
import { changeOrderStatus, createOrder } from "@/server/orders";
import { decidePayment } from "@/server/payments";
import { getTelegram } from "@/server/telegram-config";
import { saveCustomer } from "@/server/telegram-customers";
import { countFailures, sendDueMessages } from "@/server/telegram-outbox";
import { createSender } from "@/server/telegram-send";
import { visibleLength } from "@/server/telegram-texts";
import {
  FAKE_TOKEN,
  locationOf,
  photoOf,
  type FakeUser,
} from "../scripts/fake-telegram";
import { addAdmin, addProduct, only, orderInput } from "./fixtures";
import { orderOf, receiptsOf } from "./payment-fixtures";
import { buttonsOf, openShop, settled } from "./telegram-shop";
import { withCommits, type TestDb } from "./test-db";

// Paid orders on their way to the shops, and where the courier has to go.

vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/server/telegram-pictures", () => ({
  readPicture: async (name: string) => Buffer.from(`picture ${name}`),
}));

const shop = await openShop();
const { api, control, server, say, send, press, sentTo, editsOf } = shop;
const text = messages.telegram.bot;
const { paid } = text.admin;

const EGASI: FakeUser = { id: 501, first_name: "Egasi" };
const SHERIK: FakeUser = { id: 502, first_name: "Sherik" };
const HOME = { lat: 41.311081, lng: 69.240562 };
const WORK = { lat: 41.35, lng: 69.3 };
const at = ({ lat, lng }: typeof HOME) => locationOf(lat, lng);

let people = 5000;
const newCustomer = (): FakeUser => ({ id: ++people, first_name: "Aziza" });

let log: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  shop.reset();
  log = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  const logged = JSON.stringify(log.mock.calls);
  for (const secret of [FAKE_TOKEN, "+998", "Chilonzor", "41.3", "69.2"]) {
    expect(logged).not.toContain(secret);
  }
  log.mockRestore();
});
afterAll(async () => {
  await getDb().$client.end();
  await api.close();
  vi.unstubAllEnvs();
});

async function connected(db: TestDb, user: FakeUser) {
  const admin = await addAdmin(db, `admin-${user.id}`);
  await db
    .update(schema.admins)
    .set({ telegramId: user.id, name: user.first_name })
    .where(eq(schema.admins.id, admin.id));
  return admin;
}

async function place(db: TestDb, user: FakeUser | null, overrides = {}) {
  const { variants } = await addProduct(db, { name: "Atirgul <qizil>" });
  const result = await createOrder(
    db,
    orderInput(only(variants).id, {
      pickupAt: new Date(Date.now() + 86_400_000).toISOString(),
      ...overrides,
    }),
    user
      ? { source: "mini_app", customerId: await saveCustomer(db, user) }
      : { source: "web", customerId: null },
  );
  if (!result.ok) throw new Error(result.error.code);
  return only(
    await db
      .select()
      .from(schema.orders)
      .where(eq(schema.orders.publicToken, result.value.publicToken)),
  );
}

async function approve(db: TestDb, orderId: number, adminId: number) {
  const decision = { action: "approve", receiptId: null };
  const result = await decidePayment(db, { orderId, adminId }, decision);
  expect(result.ok).toBe(true);
  server.wakeSender();
}

const paidTo = (chat: number) =>
  sentTo(chat).filter((message) => String(message.text).includes(paid.title));
const pinsTo = (chat: number) =>
  sentTo(chat).filter(({ latitude }) => latitude !== undefined);

async function wait<T>(find: () => T[], count = 1): Promise<T[]> {
  await vi.waitFor(() => expect(find()).toHaveLength(count), 5000);
  return find();
}
const dataOf = (message: { reply_markup?: unknown } | undefined) =>
  buttonsOf(message ?? {}).map(({ callback_data }) => callback_data);
const lastEdit = (message: { chat_id: unknown; message_id: number }) =>
  editsOf(message).at(-1)?.payload;

const down = { error_code: 502, description: "Bad Gateway" };

describe("a paid order", () => {
  it("reaches every admin complete, with the pin after it", () =>
    withCommits(async (db) => {
      const egasi = await connected(db, EGASI);
      await connected(db, SHERIK);
      const order = await place(db, null, {
        name: "Ali <aka>",
        location: HOME,
        note: "Eshik <oldida>",
        cardText: "Onajon & dadajon",
      });
      await approve(db, order.id, egasi.id);
      for (const { id } of [EGASI, SHERIK]) {
        const [message] = await wait(() => paidTo(id));
        const [pin] = await wait(() => pinsTo(id));
        expect(message?.photo).toMatchObject({ upload: "buyurtma.jpg" });
        expect(pin).toMatchObject({
          latitude: HOME.lat,
          longitude: HOME.lng,
          reply_parameters: { message_id: message?.message_id },
        });
        expect(pin?.message_id).toBeGreaterThan(message?.message_id ?? 0);
        const caption = String(message?.text);
        for (const part of [
          `№\u00a0${order.orderNumber}`,
          "Atirgul &lt;qizil&gt;, Standart ×\u00a01",
          "Chilonzor 5, 12-uy, 34-xonadon",
          "https://yandex.uz/maps/?pt=69.240562,41.311081&amp;z=17&amp;l=map",
          "Ali &lt;aka&gt;",
          order.phone,
          "Eshik &lt;oldida&gt;",
          "Onajon &amp; dadajon",
          "soat ",
        ]) {
          expect(caption).toContain(part);
        }
        // It is passed on to outsiders.
        expect(caption).not.toMatch(/so‘m|100\u00a0000|shop\.test|Jami/);
        expect(buttonsOf(message ?? {})).toEqual([
          { text: "🚕 Kuryerga berildi", callback_data: `way:${order.id}` },
        ]);
      }
      server.wakeSender();
      await settled();
      expect(paidTo(EGASI.id)).toHaveLength(1);
      expect(pinsTo(EGASI.id)).toHaveLength(1);
    }));

  it("comes after a press in the chat too, without a pin if there is none", () =>
    withCommits(async (db) => {
      await connected(db, EGASI);
      const aziza = newCustomer();
      const order = await place(db, aziza);
      await send(aziza, photoOf("chek"));
      const [notice] = await wait(() =>
        sentTo(EGASI.id).filter(({ photo }) => photo === "chek-large"),
      );
      if (!notice) throw new Error("No notice");
      const { id } = only(await receiptsOf(db, order.id));
      await Promise.all([
        press(EGASI, `ok:${id}`, notice),
        press(EGASI, `ok:${id}`, notice),
      ]);
      const [message] = await wait(() => paidTo(EGASI.id));
      expect(message?.text).not.toContain("yandex");
      await settled();
      expect(paidTo(EGASI.id)).toHaveLength(1);
      expect(pinsTo(EGASI.id)).toEqual([]);
    }));

  it("is not announced by a rejection", () =>
    withCommits(async (db) => {
      const egasi = await connected(db, EGASI);
      const aziza = newCustomer();
      const order = await place(db, aziza, { location: HOME });
      await send(aziza, photoOf("chek"));
      await vi.waitFor(async () =>
        expect(await receiptsOf(db, order.id)).toHaveLength(1),
      );
      const { id: receiptId } = only(await receiptsOf(db, order.id));
      await decidePayment(
        db,
        { orderId: order.id, adminId: egasi.id },
        { action: "reject", receiptId, reason: "Pul tushmagan" },
      );
      expect(
        await db.$count(
          schema.telegramMessages,
          sql`kind in ('admin_paid', 'admin_location')`,
        ),
      ).toBe(0);
      server.wakeSender();
      await settled();
    }));

  it("is still sent when it is on its way already, but not when it is off", () =>
    withCommits(async (db) => {
      const egasi = await connected(db, EGASI);
      control.react = () => down;
      const going = await place(db, null, { location: HOME });
      const off = await place(db, null, { location: WORK });
      for (const { id } of [going, off]) await approve(db, id, egasi.id);
      const ids = { adminId: egasi.id };
      await changeOrderStatus(db, { ...ids, orderId: going.id, to: "on_the_way" });
      await changeOrderStatus(db, {
        ...ids,
        orderId: off.id,
        to: "cancelled",
        reason: "Tugagan",
      });
      await settled();
      control.react = () => null;
      api.calls.length = 0;
      await db
        .update(schema.telegramMessages)
        .set({ nextAttemptAt: new Date(0) });
      server.wakeSender();
      const [message] = await wait(() => paidTo(EGASI.id));
      expect(message?.text).toContain(String(going.orderNumber));
      expect(dataOf(message)).toEqual([`done:${going.id}`]);
      expect(await wait(() => pinsTo(EGASI.id))).toMatchObject([
        { latitude: HOME.lat },
      ]);
      await vi.waitFor(async () =>
        expect(
          await db.$count(schema.telegramMessages, sql`status = 'pending'`),
        ).toBe(0),
      );
      expect(paidTo(EGASI.id)).toHaveLength(1);
    }));

  it("keeps the pin back until its message has left", () =>
    withCommits(async (db) => {
      const egasi = await connected(db, EGASI);
      const order = await place(db, null, { location: HOME });
      control.react = ({ payload }) =>
        /buyurtma\.jpg/.test(JSON.stringify(payload)) ||
        String(payload.text).includes(paid.title)
          ? down
          : null;
      await approve(db, order.id, egasi.id);
      await vi.waitFor(async () =>
        expect(
          await db.$count(schema.telegramMessages, sql`error = 'unreachable'`),
        ).toBe(1),
      );
      control.react = () => null;
      server.wakeSender();
      await settled();
      expect(pinsTo(EGASI.id)).toEqual([]);
      await db
        .update(schema.telegramMessages)
        .set({ nextAttemptAt: new Date(0) });
      server.wakeSender();
      await wait(() => pinsTo(EGASI.id));
      const last = sentTo(EGASI.id).slice(-2);
      expect(last[0]?.text).toContain(paid.title);
      expect(last[1]?.latitude).toBe(HOME.lat);
    }));

  it.each([
    ["refused", { error_code: 400, description: "Bad Request: IMAGE_PROCESS" }],
    ["too slow", "drop" as const],
  ])("goes out as text when the picture is %s", (_name, trouble) =>
    withCommits(async (db) => {
      const egasi = await connected(db, EGASI);
      const order = await place(db, null);
      control.react = ({ method }) => (method === "sendPhoto" ? trouble : null);
      await approve(db, order.id, egasi.id);
      const found = () => paidTo(EGASI.id).filter((message) => !message.photo);
      const [message] = await wait(found);
      expect(message?.text).toContain(order.phone);
      expect(dataOf(message)).toEqual([`way:${order.id}`]);
      if (!message) return;
      await press(EGASI, `way:${order.id}`, message);
      await vi.waitFor(() =>
        expect(editsOf(message).at(-1)?.method).toBe("editMessageText"),
      );
    }),
  );

  it("leaves nothing out when it is long, however long", () =>
    withCommits(async (db) => {
      const egasi = await connected(db, EGASI);
      const { variants } = await addProduct(db, {
        name: "N".repeat(120),
        variants: Array.from({ length: 20 }, (_, index) => ({
          label: `${"v".repeat(55)}-${index};`,
        })),
      });
      const input = {
        deliveryAddress: "Uzoq ko‘cha ".repeat(25).trim(),
        note: "<".repeat(500),
        cardText: "&".repeat(300),
        location: HOME,
      };
      const long = await place(db, null, input);
      const longest = await place(db, null, {
        ...input,
        items: variants.map(({ id }) => ({ variantId: id, quantity: 2 })),
        total: 4_000_000,
      });

      await approve(db, long.id, egasi.id);
      const [message] = await wait(() => paidTo(EGASI.id));
      expect(message).not.toHaveProperty("photo");
      const photo = sentTo(EGASI.id).find((sent) => sent.photo);
      expect(photo).toMatchObject({ text: undefined });
      expect(photo).not.toHaveProperty("reply_markup");
      expect(photo?.message_id).toBeLessThan(message?.message_id ?? 0);
      for (const part of [input.deliveryAddress, "&lt;".repeat(500), "&amp;".repeat(300)]) {
        expect(message?.text).toContain(part);
      }
      expect(dataOf(message)).toEqual([`way:${long.id}`]);
      await wait(() => pinsTo(EGASI.id));

      api.calls.length = 0;
      await approve(db, longest.id, egasi.id);
      await wait(() => pinsTo(EGASI.id));
      const parts = sentTo(EGASI.id).filter((sent) => sent.text);
      expect(parts.length).toBeGreaterThan(1);
      const whole = parts.map((part) => part.text).join("\n");
      for (let index = 0; index < 20; index++) {
        expect(whole).toContain(`-${index}; ×\u00a02`);
      }
      expect(whole).toContain("&lt;".repeat(500));
      expect(whole).toContain("&amp;".repeat(300));
      for (const part of parts) {
        expect(visibleLength(String(part.text))).toBeLessThanOrEqual(4096);
      }
      expect(parts.map(dataOf)).toEqual([
        ...parts.slice(1).map(() => []),
        [`way:${longest.id}`],
      ]);
    }));

  it("waits as long as a 429 says and gives up on whoever blocked the bot", () =>
    withCommits(async (db) => {
      const egasi = await connected(db, EGASI);
      await connected(db, SHERIK);
      const order = await place(db, null, { location: HOME });
      control.react = ({ payload }) =>
        payload.chat_id === EGASI.id
          ? { error_code: 403, description: "Forbidden: bot was blocked" }
          : null;
      await approve(db, order.id, egasi.id);
      await wait(() => pinsTo(SHERIK.id));
      const failed = sql`status = 'failed' and error = 'blocked'
        and kind in ('admin_paid', 'admin_location')`;
      await vi.waitFor(async () =>
        expect(await db.$count(schema.telegramMessages, failed)).toBe(2),
      );
      control.react = () => null;
      api.calls.length = 0;
      await say(EGASI, "/start");
      await wait(() => pinsTo(EGASI.id));
      expect(paidTo(EGASI.id)).toHaveLength(1);

      control.react = () => ({
        error_code: 429,
        description: "Too Many Requests",
        parameters: { retry_after: 60 },
      });
      const next = await place(db, null);
      await approve(db, next.id, egasi.id);
      await vi.waitFor(async () =>
        expect(
          await db.$count(schema.telegramMessages, sql`error = 'rate_limited'`),
        ).toBe(1),
      );
      const calls = api.calls.length;
      control.react = () => null;
      server.wakeSender();
      await settled();
      expect(api.calls).toHaveLength(calls);
    }));

  it("is sent once by several servers", () =>
    withCommits(async (db) => {
      const egasi = await connected(db, EGASI);
      await connected(db, SHERIK);
      const telegram = getTelegram();
      if (!telegram) throw new Error("The bot is off");
      for (let i = 0; i < 4; i++) {
        const order = await place(db, null, { location: HOME });
        await decidePayment(
          db,
          { orderId: order.id, adminId: egasi.id },
          { action: "approve", receiptId: null },
        );
      }
      const round = () => sendDueMessages(db, createSender(telegram));
      await Promise.all([round(), round(), round(), round()]);
      // A pin may have been passed over while its message was on the way.
      await round();
      for (const { id } of [EGASI, SHERIK]) {
        expect(paidTo(id)).toHaveLength(4);
        expect(pinsTo(id)).toHaveLength(4);
      }
    }));
});

describe("the buttons under it", () => {
  async function sent(db: TestDb, user: FakeUser | null = null) {
    const egasi = await connected(db, EGASI);
    const sherik = await connected(db, SHERIK);
    const order = await place(db, user);
    await approve(db, order.id, egasi.id);
    const [mine] = await wait(() => paidTo(EGASI.id));
    const [theirs] = await wait(() => paidTo(SHERIK.id));
    if (!mine || !theirs) throw new Error("Not sent");
    // The copies are written down right after they have been sent.
    await vi.waitFor(async () =>
      expect(await db.$count(schema.telegramOrderCopies)).toBe(2),
    );
    return { egasi, sherik, order, mine, theirs, copies: [mine, theirs] };
  }

  it("move the order on, on every copy, and tell the customer", () =>
    withCommits(async (db) => {
      const aziza = newCustomer();
      const { sherik, order, mine, theirs, copies } = await sent(db, aziza);
      const first = await press(EGASI, `way:${order.id}`, mine);
      expect(first.text).toBe(paid.done.on_the_way);
      await vi.waitFor(() => {
        for (const copy of copies) {
          expect(dataOf(lastEdit(copy))).toEqual([`done:${order.id}`]);
          expect(lastEdit(copy)?.caption).toBe(copy.text);
        }
      }, 3000);
      const second = await press(SHERIK, `done:${order.id}`, theirs);
      expect(second.text).toBe(paid.done.delivered);
      await vi.waitFor(() => {
        for (const copy of copies) expect(dataOf(lastEdit(copy))).toEqual([]);
      }, 3000);
      expect((await orderOf(db, order.id)).status).toBe("delivered");
      const history = await db
        .select()
        .from(schema.orderStatusHistory)
        .orderBy(schema.orderStatusHistory.id);
      expect(history.at(-1)).toMatchObject({
        toStatus: "delivered",
        changedByAdminId: sherik.id,
      });
      await vi.waitFor(() =>
        expect(JSON.stringify(sentTo(aziza.id))).toContain("yetkazildi"),
      );
      const open = sql`finished_at is null`;
      await vi.waitFor(async () =>
        expect(await db.$count(schema.telegramOrderCopies, open)).toBe(0),
      );
    }));

  it("work once, whoever presses at the same moment", () =>
    withCommits(async (db) => {
      const { order, mine, theirs, copies } = await sent(db);
      const answers = await Promise.all([
        press(EGASI, `way:${order.id}`, mine),
        press(EGASI, `way:${order.id}`, mine),
        press(SHERIK, `way:${order.id}`, theirs),
      ]);
      expect(answers.map((answer) => answer.text).sort()).toEqual(
        [
          paid.done.on_the_way,
          paid.already.on_the_way,
          paid.already.on_the_way,
        ].sort(),
      );
      await vi.waitFor(() => {
        for (const copy of copies) {
          expect(dataOf(lastEdit(copy))).toEqual([`done:${order.id}`]);
        }
      }, 3000);
      // New, confirmed, on the way.
      expect(await db.$count(schema.orderStatusHistory)).toBe(3);
    }));

  it("follow the panel, and a cancelled order says so", () =>
    withCommits(async (db) => {
      const { egasi, order, mine, copies } = await sent(db);
      const ids = { orderId: order.id, adminId: egasi.id };
      await changeOrderStatus(db, { ...ids, to: "on_the_way" });
      server.wakeSender();
      await vi.waitFor(() => {
        for (const copy of copies) {
          expect(dataOf(lastEdit(copy))).toEqual([`done:${order.id}`]);
        }
      }, 3000);
      // Pressed before the change was seen.
      const late = await press(EGASI, `way:${order.id}`, mine);
      expect(late).toMatchObject({
        text: paid.already.on_the_way,
        show_alert: true,
      });
      const reason = "Mijoz qaytardi";
      await changeOrderStatus(db, { ...ids, to: "cancelled", reason });
      server.wakeSender();
      await vi.waitFor(() => {
        for (const copy of copies) {
          expect(dataOf(lastEdit(copy))).toEqual([]);
          expect(lastEdit(copy)?.caption).toContain(paid.cancelled);
          expect(lastEdit(copy)?.caption).not.toContain(reason);
        }
      }, 3000);
      expect((await press(EGASI, `done:${order.id}`, mine)).text).toBe(
        paid.already.cancelled,
      );
    }));

  it("catch up when Telegram was away", () =>
    withCommits(async (db) => {
      const { order, mine, theirs } = await sent(db);
      control.react = ({ method }) =>
        method.startsWith("editMessage") ? "drop" : null;
      await press(EGASI, `way:${order.id}`, mine);
      await vi.waitFor(() => expect(log).toHaveBeenCalled());
      control.react = () => null;
      await settled();
      await db
        .update(schema.telegramOrderCopies)
        .set({ nextAttemptAt: new Date(0) });
      server.wakeSender();
      await vi.waitFor(
        () => expect(dataOf(lastEdit(theirs))).toEqual([`done:${order.id}`]),
        3000,
      );
    }));

  it("are for connected admins only, and dead in a group", () =>
    withCommits(async (db) => {
      const { egasi, order, mine, theirs } = await sent(db);
      const data = `way:${order.id}`;
      expect(await press(newCustomer(), data, mine)).toMatchObject({
        text: text.admin.strangers,
      });
      const old = { chat_id: -100555, message_id: 7 };
      expect(await press(EGASI, data, old)).not.toHaveProperty("text");
      expect((await orderOf(db, order.id)).status).toBe("confirmed");
      expect((await press(EGASI, "way:999999", mine)).text).toBe(
        text.admin.gone,
      );

      await db
        .update(schema.admins)
        .set({ telegramId: null })
        .where(eq(schema.admins.id, egasi.id));
      expect((await press(EGASI, data, mine)).text).toBe(text.admin.strangers);
      await press(SHERIK, data, theirs);
      // The button comes off, and nothing new is told.
      await vi.waitFor(() =>
        expect(editsOf(mine).at(-1)?.method).toBe("editMessageReplyMarkup"),
      );
      expect(dataOf(lastEdit(mine))).toEqual([]);
    }));
});

describe("a location from the chat", () => {
  const locationIn = async (db: TestDb, id: number) => {
    const { deliveryLat, deliveryLng } = await orderOf(db, id);
    return { lat: deliveryLat, lng: deliveryLng };
  };
  const answersTo = (user: FakeUser, answer: string) =>
    sentTo(user.id).filter((message) => message.text === answer);
  const askedOf = (user: FakeUser) =>
    sentTo(user.id).filter((message) =>
      String(message.text).includes(text.location.ask),
    );

  it("is asked for after a receipt, and the button goes away after use", () =>
    withCommits(async (db) => {
      const aziza = newCustomer();
      const order = await place(db, aziza);
      await send(aziza, photoOf("chek"));
      const [question] = await wait(() => askedOf(aziza));
      expect(question?.text).toContain("Chek qabul qilindi");
      expect(question?.reply_markup).toMatchObject({
        keyboard: [[{ request_location: true }]],
      });
      // A better picture is no reason to ask again.
      await send(aziza, photoOf("chek-2"));
      await vi.waitFor(async () =>
        expect(await receiptsOf(db, order.id)).toHaveLength(2),
      );
      await send(aziza, at(HOME));
      const taken = text.location.taken(text.order(order.orderNumber));
      const [answer] = await wait(() => answersTo(aziza, taken));
      expect(answer?.reply_markup).toEqual({ remove_keyboard: true });
      expect(await locationIn(db, order.id)).toEqual(HOME);
      expect(askedOf(aziza)).toHaveLength(1);
      await say(aziza, "Rahmat");
      await wait(() => answersTo(aziza, text.hint));
    }));

  it("is not asked for when the order has one", () =>
    withCommits(async (db) => {
      const aziza = newCustomer();
      await place(db, aziza, { location: HOME });
      await send(aziza, photoOf("chek"));
      await wait(() =>
        sentTo(aziza.id).filter((message) =>
          String(message.text).includes("Chek qabul qilindi"),
        ),
      );
      expect(askedOf(aziza)).toEqual([]);
    }));

  it("is optional: writing something else takes the button away", () =>
    withCommits(async (db) => {
      const aziza = newCustomer();
      const order = await place(db, aziza);
      await send(aziza, photoOf("chek"));
      await wait(() => askedOf(aziza));
      await say(aziza, "Kerak emas");
      const [skipped] = await wait(() =>
        answersTo(aziza, text.location.skipped),
      );
      expect(skipped?.reply_markup).toEqual({ remove_keyboard: true });
      await say(aziza, "Rahmat");
      await wait(() => answersTo(aziza, text.hint));
      expect(await locationIn(db, order.id)).toEqual({ lat: null, lng: null });

      await db.update(schema.customers).set({ asksLocation: true });
      await say(aziza, "/start");
      await wait(() => answersTo(aziza, text.greeting));
      expect(answersTo(aziza, text.location.skipped)).toHaveLength(2);
    }));

  it("is given to the order that is chosen", () =>
    withCommits(async (db) => {
      const [aziza, bobur] = [newCustomer(), newCustomer()];
      const first = await place(db, aziza);
      const second = await place(db, aziza);
      await send(aziza, at(HOME));
      const [question] = await wait(() =>
        answersTo(aziza, text.location.whichOrder),
      );
      if (!question) throw new Error("Not asked");
      expect(dataOf(question)).toEqual([`at:${second.id}`, `at:${first.id}`]);
      expect(question).toHaveProperty("reply_parameters.message_id");
      const content = {
        text: "?",
        reply_to_message: { message_id: 1, ...at(HOME) },
      };
      const choice = `at:${first.id}`;
      expect((await press(bobur, choice, question, content)).text).toBe(
        text.location.notNeeded,
      );
      expect((await press(aziza, choice, question)).text).toBe(
        text.location.lost,
      );
      expect(await locationIn(db, first.id)).toEqual({ lat: null, lng: null });
      await press(aziza, choice, question, content);
      const taken = text.location.taken(text.order(first.orderNumber));
      const [answer] = await wait(() => answersTo(aziza, taken));
      expect(answer?.reply_markup).toEqual({ remove_keyboard: true });
      expect(await locationIn(db, first.id)).toEqual(HOME);
      expect(await locationIn(db, second.id)).toEqual({ lat: null, lng: null });
    }));

  it("needs an order that is still to be delivered", () =>
    withCommits(async (db) => {
      const { id: adminId } = await addAdmin(db);
      const aziza = newCustomer();
      const order = await place(db, aziza);
      const ids = { orderId: order.id, adminId };
      await approve(db, order.id, adminId);
      await changeOrderStatus(db, { ...ids, to: "on_the_way" });
      await send(aziza, at(HOME));
      await vi.waitFor(async () =>
        expect(await locationIn(db, order.id)).toEqual(HOME),
      );
      await changeOrderStatus(db, { ...ids, to: "delivered" });
      await send(aziza, at(WORK));
      await wait(() => answersTo(aziza, text.location.noOrder));
      expect(await locationIn(db, order.id)).toEqual(HOME);
    }));

  it("after the approval sends a pin, once for every place", () =>
    withCommits(async (db) => {
      const egasi = await connected(db, EGASI);
      const aziza = newCustomer();
      const order = await place(db, aziza);
      await send(aziza, at(WORK));
      await vi.waitFor(async () =>
        expect(await locationIn(db, order.id)).toEqual(WORK),
      );
      await settled();
      // Nobody has paid yet.
      expect(pinsTo(EGASI.id)).toEqual([]);
      await approve(db, order.id, egasi.id);
      await wait(() => pinsTo(EGASI.id));
      const message = only(paidTo(EGASI.id));

      await send(aziza, at(WORK));
      await send(aziza, at(HOME));
      await wait(() => pinsTo(EGASI.id), 2);
      await settled();
      expect(pinsTo(EGASI.id).map(({ latitude }) => latitude)).toEqual([
        WORK.lat,
        HOME.lat,
      ]);
      // The link to the map in the message leads to the new place as well.
      await vi.waitFor(() =>
        expect(lastEdit(message)?.caption).toContain("69.240562,41.311081"),
      );
      expect(dataOf(lastEdit(message))).toEqual([`way:${order.id}`]);
    }));

  it("sends one pin when it comes together with the approval", () =>
    withCommits(async (db) => {
      const egasi = await connected(db, EGASI);
      for (let round = 0; round < 8; round++) {
        const aziza = newCustomer();
        const order = await place(db, aziza);
        await Promise.all([
          decidePayment(
            db,
            { orderId: order.id, adminId: egasi.id },
            { action: "approve", receiptId: null },
          ),
          setOrderLocation(db, {
            orderId: order.id,
            telegramId: aziza.id,
            location: HOME,
          }),
        ]);
        expect(
          await db.$count(
            schema.telegramMessages,
            sql`order_id = ${order.id} and kind = 'admin_location'`,
          ),
        ).toBe(1);
      }
    }));

  it("cannot be sent without end", () =>
    withCommits(async (db) => {
      const aziza = newCustomer();
      const order = await place(db, aziza);
      for (let i = 0; i < 13; i++) {
        await send(aziza, locationOf(40 + i / 100, 69));
        await vi.waitFor(async () =>
          expect((await orderOf(db, order.id)).locationVersion).toBe(
            Math.min(i + 1, 10),
          ),
        );
      }
      await settled();
      expect(answersTo(aziza, text.location.tooMany)).toHaveLength(1);
    }));
});

it("what was meant for the group of old stays unsent", () =>
  withCommits(async (db) => {
    const order = await place(db, null);
    const values = { orderId: order.id, kind: "admin_new_order" as const };
    await db.insert(schema.telegramMessages).values(values);
    const [receipt] = await db
      .insert(schema.receipts)
      .values({
        orderId: order.id,
        kind: "photo",
        isDocument: false,
        fileId: "a",
        fileUniqueId: "a",
        state: "approved",
      })
      .returning();
    await db.insert(schema.telegramReceiptCopies).values({
      chatId: -1009999,
      messageId: 5,
      receiptId: receipt?.id ?? 0,
      isCaption: true,
    });
    server.wakeSender();
    await vi.waitFor(async () =>
      expect(await db.select().from(schema.telegramMessages)).toMatchObject([
        { status: "skipped" },
      ]),
    );
    await settled();
    expect(api.calls).toEqual([]);
    await db
      .update(schema.telegramMessages)
      .set({ status: "failed", error: "blocked" });
    expect(await countFailures(db, new Date(0))).toEqual([]);
  }));
