import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "@/db/schema";
import { changeOrderStatus, createOrder } from "@/server/orders";
import { decidePayment } from "@/server/payments";
import type { Telegram } from "@/server/telegram-config";
import {
  getOrderDefaults,
  linkOrder,
  saveCustomer,
  startPayload,
} from "@/server/telegram-customers";
import {
  countFailures,
  retryBlocked,
  sendDueMessages,
  type Sender,
} from "@/server/telegram-outbox";
import { createSender } from "@/server/telegram-send";
import {
  adminMessage,
  customerMessage,
  getMessageOrder,
  visibleLength,
} from "@/server/telegram-texts";
import {
  FAKE_TOKEN,
  startFakeApi,
  type Reaction,
} from "../scripts/fake-telegram";
import {
  addAdmin,
  addProduct,
  addVariant,
  GUEST,
  NOW,
  only,
  orderInput,
} from "./fixtures";
import * as testDb from "./test-db";
import type { TestDb } from "./test-db";

// Whatever the real pictures are, and whether they are there.
vi.mock("@/server/telegram-pictures", () => ({
  readPicture: async () => Buffer.from("picture"),
}));

const AZIZA = { id: 777, first_name: "Aziza", username: "aziza" };
const BOBUR = { id: 888, first_name: "Bobur" };
/** The admin who is connected in every test here. */
const OWNER = 501;
const MINUTE = 60_000;
const after = (minutes: number) => new Date(NOW.getTime() + minutes * MINUTE);

let api: Awaited<ReturnType<typeof startFakeApi>>;
let react: (chat: unknown) => Reaction;
let telegram: Telegram;
let sender: Sender;
let log: ReturnType<typeof vi.spyOn>;

const withOwner =
  (run: (db: TestDb) => Promise<void>) => async (db: TestDb) => {
    await connect(db, OWNER);
    await run(db);
  };
const withRollback = (run: (db: TestDb) => Promise<void>) =>
  testDb.withRollback(withOwner(run));
const withCommits = (run: (db: TestDb) => Promise<void>) =>
  testDb.withCommits(withOwner(run));

async function connect(db: TestDb, telegramId: number) {
  const admin = await addAdmin(db, `ulangan-${telegramId}`);
  await db
    .update(schema.admins)
    .set({ telegramId })
    .where(eq(schema.admins.id, admin.id));
  return admin;
}

const newSender = () => createSender(telegram);

beforeEach(async () => {
  react = () => null;
  api = await startFakeApi({ react: ({ payload }) => react(payload.chat_id) });
  telegram = {
    token: FAKE_TOKEN,
    appUrl: "https://shop.test",
    apiRoot: api.root,
  };
  sender = newSender();
  log = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(async () => {
  // Whatever went wrong in a test, the token and the calls stay out of the log.
  const logged = JSON.stringify(log.mock.calls);
  expect(logged).not.toContain(FAKE_TOKEN);
  expect(logged).not.toContain("+998");
  log.mockRestore();
  await api.close();
});

/** An order from the Mini App, or from the site without a user. */
async function place(
  db: TestDb,
  user: typeof AZIZA | typeof BOBUR | null = AZIZA,
  overrides: object = {},
  config: Telegram | null = telegram,
) {
  const variant = await addVariant(db);
  const input = orderInput(variant.id, overrides);
  const origin = user
    ? { source: "mini_app" as const, customerId: await saveCustomer(db, user) }
    : GUEST;
  const result = await createOrder(db, input, origin, NOW, config);
  if (!result.ok) throw new Error(result.error.code);
  const { id } = only(
    await db
      .select({ id: schema.orders.id })
      .from(schema.orders)
      .where(eq(schema.orders.publicToken, result.value.publicToken)),
  );
  return { ...result.value, id, input, origin };
}

let admins = 0;
async function moveTo(
  db: TestDb,
  orderId: number,
  to: "confirmed" | "on_the_way" | "delivered" | "cancelled",
  now = NOW,
) {
  const { id: adminId } = await addAdmin(db, `admin-${++admins}`);
  if (to === "confirmed") {
    const ids = { orderId, adminId };
    const decision = { action: "approve", receiptId: null };
    expect(await decidePayment(db, ids, decision, now, telegram)).toEqual({
      ok: true,
      value: { payment: "paid" },
    });
    return;
  }
  const change =
    to === "cancelled"
      ? { orderId, adminId, to, reason: "Ichki sabab" }
      : { orderId, adminId, to };
  expect(await changeOrderStatus(db, change, now, telegram)).toMatchObject({
    ok: true,
  });
}

const rows = (db: TestDb) =>
  db
    .select({
      kind: schema.telegramMessages.kind,
      status: schema.telegramMessages.status,
      error: schema.telegramMessages.error,
      attempts: schema.telegramMessages.attempts,
    })
    .from(schema.telegramMessages)
    .orderBy(schema.telegramMessages.id);

const sendAt = (db: TestDb, minutes = 0, by = sender) =>
  sendDueMessages(db, by, () => after(minutes));

describe("queueing", () => {
  it("queues for the customer and the admin, in the order's transaction", () =>
    withRollback(async (db) => {
      const { id } = await place(db);
      expect(await rows(db)).toMatchObject([
        { kind: "order_created", status: "pending" },
        { kind: "admin_new_order", status: "pending" },
      ]);
      await moveTo(db, id, "confirmed");
      await moveTo(db, id, "on_the_way");
      await moveTo(db, id, "delivered");
      expect((await rows(db)).map(({ kind }) => kind)).toEqual([
        "order_created",
        "admin_new_order",
        "order_confirmed",
        "admin_paid",
        "order_on_the_way",
        "order_delivered",
      ]);
    }));

  it("queues nothing for a guest except the notes to the admin", () =>
    withRollback(async (db) => {
      const { id } = await place(db, null);
      await moveTo(db, id, "confirmed");
      expect((await rows(db)).map(({ kind }) => kind)).toEqual([
        "admin_new_order",
        "admin_paid",
      ]);
    }));

  it("queues nothing without a bot, and nothing for admins without Telegram", () =>
    withRollback(async (db) => {
      await place(db, AZIZA, {}, null);
      expect(await rows(db)).toEqual([]);
      await db.update(schema.admins).set({ telegramId: null });
      await addAdmin(db);
      await place(db, AZIZA);
      expect((await rows(db)).map(({ kind }) => kind)).toEqual([
        "order_created",
      ]);
    }));

  it("does not queue again when the same order is submitted again", () =>
    withRollback(async (db) => {
      const { input, origin } = await place(db);
      expect(
        await createOrder(db, input, origin, NOW, telegram),
      ).toMatchObject({ ok: true, value: { repeated: true } });
      expect(await rows(db)).toHaveLength(2);
    }));

  it("leaves neither the order nor the messages when one of them fails", () =>
    withCommits(async (db) => {
      const { id } = await place(db);
      await db.execute(sql`delete from telegram_messages`);
      await db.execute(sql`
        create function fail_messages() returns trigger language plpgsql
        as $$ begin raise exception 'test failure'; end $$`);
      await db.execute(sql`
        create trigger fail_messages after insert on telegram_messages
        execute function fail_messages()`);
      try {
        await expect(place(db)).rejects.toThrow();
        const { id: adminId } = await addAdmin(db);
        await expect(
          decidePayment(
            db,
            { orderId: id, adminId },
            { action: "approve", receiptId: null },
            NOW,
            telegram,
          ),
        ).rejects.toThrow();
      } finally {
        await db.execute(sql`drop function fail_messages cascade`);
      }
      expect(only(await db.select().from(schema.orders)).status).toBe("new");
      expect(only(await db.select().from(schema.payments)).status).toBe(
        "pending",
      );
      expect(await rows(db)).toEqual([]);
    }));
});

describe("sending", () => {
  it("sends each message once, with its button", () =>
    withRollback(async (db) => {
      const { publicToken, orderNumber } = await place(db);
      await sendAt(db);
      await sendAt(db, 10);
      const [customer, admin, ...more] = api.sent();
      expect(more).toEqual([]);
      expect(customer).toMatchObject({
        chat_id: AZIZA.id,
        parse_mode: "HTML",
        text: expect.stringContaining(String(orderNumber)),
        reply_markup: {
          inline_keyboard: [
            [{ copy_text: { text: "8600123412341234" } }],
            [
              {
                web_app: { url: `https://shop.test/buyurtma/${publicToken}` },
              },
            ],
          ],
        },
      });
      expect(customer?.text).toContain("Dushanba, 15-iyun, soat 17:00");
      expect(admin).toMatchObject({
        chat_id: OWNER,
        reply_markup: {
          inline_keyboard: [
            [{ web_app: { url: "https://shop.test/admin/telegram" } }],
          ],
        },
      });
      expect(await rows(db)).toMatchObject([
        { status: "sent", attempts: 1, error: null },
        { status: "sent", attempts: 1, error: null },
      ]);
    }));

  it("does not let parallel senders send anything twice", () =>
    withCommits(async (db) => {
      for (let i = 0; i < 12; i++) await place(db);
      const senders = Array.from({ length: 6 }, newSender);
      await Promise.all(senders.map((by) => sendAt(db, 0, by)));
      expect(api.sent()).toHaveLength(24);
      expect(new Set(api.sent().map(({ text }) => text)).size).toBe(24);
      expect((await rows(db)).every(({ attempts }) => attempts === 1)).toBe(true);
    }));

  it("holds no lock on the order or the row during a call", () =>
    withCommits(async (db) => {
      const { id } = await place(db, AZIZA);
      const { send } = sender;
      let moved = false;
      sender.send = async (...message) => {
        if (!moved) {
          moved = true;
          await moveTo(db, id, "confirmed");
        }
        return send(...message);
      };
      await sendAt(db);
      // The first was on its way; what the change overtook is not sent.
      expect(await rows(db)).toMatchObject([
        { kind: "order_created", status: "sent" },
        { kind: "admin_new_order", status: "skipped" },
        { kind: "order_confirmed", status: "sent" },
        { kind: "admin_paid", status: "sent" },
      ]);
    }));

  it("takes over the row of a sender that died, but not before its time", () =>
    withRollback(async (db) => {
      await place(db, null);
      const dead = newSender();
      dead.send = () => new Promise(() => {});
      void sendAt(db, 0, dead);
      await vi.waitFor(async () =>
        expect(await rows(db)).toMatchObject([{ attempts: 1 }]),
      );
      await sendAt(db, 0.9);
      expect(api.sent()).toHaveLength(0);
      await sendAt(db, 1);
      expect(api.sent()).toHaveLength(1);
    }));

  it("does not send what a newer status has overtaken", () =>
    withRollback(async (db) => {
      const { id } = await place(db);
      await moveTo(db, id, "confirmed");
      await moveTo(db, id, "cancelled");
      await sendAt(db);
      expect(await rows(db)).toMatchObject([
        { kind: "order_created", status: "skipped" },
        { kind: "admin_new_order", status: "skipped" },
        { kind: "order_confirmed", status: "skipped" },
        { kind: "admin_paid", status: "skipped" },
        { kind: "order_cancelled", status: "sent" },
      ]);
      const text = String(only(api.sent()).text);
      expect(text).toContain("bekor qilindi");
      expect(text).not.toContain("Ichki sabab");
    }));

  it("gives up on what is twelve hours late", () =>
    withRollback(async (db) => {
      await place(db, null);
      await sendAt(db, 12 * 60 + 1);
      expect(api.sent()).toEqual([]);
      expect(await rows(db)).toMatchObject([
        { status: "failed", error: "expired" },
      ]);
    }));
});

describe("trouble with Telegram", () => {
  it("waits as long as a 429 says, with everything", () =>
    withRollback(async (db) => {
      await place(db);
      react = () => ({
        error_code: 429,
        description: "Too Many Requests: retry after 90",
        parameters: { retry_after: 90 },
      });
      expect(await sendAt(db)).toEqual({ pausedUntil: after(1.5).getTime() });
      expect(api.sent()).toHaveLength(1);
      react = () => null;
      await sendAt(db, 1.4);
      // The second message was not tried yet; the first keeps its own pause.
      expect(api.sent()).toHaveLength(2);
      await sendAt(db, 1.5);
      expect(api.sent()).toHaveLength(3);
      expect((await rows(db)).map(({ status }) => status)).toEqual([
        "sent",
        "sent",
      ]);
    }));

  it.each([
    ["no answer", "drop" as const],
    ["a 502", { error_code: 502, description: "Bad Gateway" }],
  ])("tries again after %s, with growing pauses and an end", (_name, trouble) =>
    withRollback(async (db) => {
      await place(db, null);
      react = () => trouble;
      const triedAt: number[] = [];
      for (let minute = 0; minute <= 13 * 60; minute += 0.25) {
        const before = api.sent().length;
        await sendAt(db, minute);
        if (api.sent().length > before) triedAt.push(minute);
      }
      const pauses = triedAt.slice(1).map((at, i) => at - (triedAt[i] ?? 0));
      expect(pauses.slice(0, 5)).toEqual([0.5, 1, 5, 15, 60]);
      expect(triedAt.length).toBeLessThan(18);
      expect(await rows(db)).toMatchObject([
        { status: "failed", error: "unreachable" },
      ]);
    }), 30_000);

  it("gives up at once on a customer who blocked the bot", () =>
    withRollback(async (db) => {
      const { id } = await place(db);
      react = (chat) =>
        chat === AZIZA.id
          ? {
              error_code: 403,
              description: "Forbidden: bot was blocked by the user",
            }
          : null;
      await sendAt(db);
      await sendAt(db, 60);
      expect(await rows(db)).toMatchObject([
        { status: "failed", error: "blocked", attempts: 1 },
        { status: "sent" },
      ]);
      expect(await countFailures(db, NOW)).toEqual([
        { toAdmins: false, error: "blocked", count: 1 },
      ]);
      expect(await countFailures(db, after(1))).toEqual([]);

      // They allow the bot to write: what is still true goes out.
      react = () => null;
      await retryBlocked(db, BOBUR.id, after(61));
      await sendAt(db, 61);
      expect(api.sent()).toHaveLength(2);
      await retryBlocked(db, AZIZA.id, after(61));
      await sendAt(db, 61);
      expect(api.sent()).toHaveLength(3);
      expect((await rows(db))[0]).toMatchObject({ status: "sent", error: null });

      // But not what is out of date.
      react = () => ({ error_code: 403, description: "Forbidden" });
      await moveTo(db, id, "confirmed");
      await sendAt(db, 62);
      await moveTo(db, id, "on_the_way", after(62));
      react = () => null;
      await retryBlocked(db, AZIZA.id, after(63));
      await sendAt(db, 63);
      expect(await rows(db)).toMatchObject([
        { status: "sent" },
        { status: "sent" },
        { kind: "order_confirmed", status: "skipped" },
        // Work to do does not get old with the status, but he blocked the bot.
        { kind: "admin_paid", status: "failed" },
        { kind: "order_on_the_way", status: "sent" },
      ]);
    }));

  it.each([
    ["Bad Request: chat not found", "chat_not_found"],
    ["Bad Request: can't parse entities", "rejected"],
  ])("gives up at once after %j", (description, error) =>
    withRollback(async (db) => {
      await place(db, null);
      react = () => ({ error_code: 400, description });
      await sendAt(db);
      expect(await rows(db)).toMatchObject([{ status: "failed", error }]);
    }));

  it("keeps trying with a refused token: the owner can correct it", () =>
    withRollback(async (db) => {
      await place(db);
      react = () => ({ error_code: 401, description: "Unauthorized" });
      await sendAt(db);
      expect(api.sent()).toHaveLength(1);
      expect(await rows(db)).toMatchObject([
        { status: "pending", error: "bad_token" },
        { status: "pending", attempts: 0 },
      ]);
    }));

  it("quotes neither the token nor an order link in the log", () =>
    withRollback(async (db) => {
      const { publicToken } = await place(db);
      react = () => ({
        error_code: 400,
        description: `Bad Request: Web App URL 'https://shop.test/buyurtma/${publicToken}' is invalid`,
      });
      await sendAt(db);
      react = () => "drop";
      await place(db);
      await sendAt(db, 1);
      const logged = JSON.stringify(log.mock.calls);
      expect(logged).toContain("answered 400");
      expect(logged).toContain("sendPhoto");
      expect(logged).not.toContain(publicToken);
    }));
});

describe("texts", () => {
  const load = async (db: TestDb, id: number) => {
    const order = await getMessageOrder(db, id);
    if (!order) throw new Error("No order");
    return order;
  };

  it("escapes everything that people typed", () =>
    withRollback(async (db) => {
      const { variants } = await addProduct(db, {
        name: "Gul <b>&",
        variants: [{ label: '"15" dona' }],
      });
      const { id } = await place(db, AZIZA, {
        name: "<a href='x'>Ali</a>",
        note: "1 < 2 & 3 > 2",
        cardText: "Opam</b><i>",
        items: [{ variantId: only(variants).id, quantity: 1 }],
      });
      const { html } = adminMessage(await load(db, id), telegram);
      expect(html).toContain("&lt;a href='x'&gt;Ali&lt;/a&gt;");
      expect(html).toContain("1 &lt; 2 &amp; 3 &gt; 2");
      expect(html).toContain("Opam&lt;/b&gt;&lt;i&gt;");
      expect(html).toContain("Gul &lt;b&gt;&amp;, &quot;15&quot; dona");
      // Only our own tags are left.
      expect(html.match(/<[^>]*>/g)?.every((tag) => /^<\/?b>$/.test(tag))).toBe(
        true,
      );
    }));

  it("keeps the longest possible order within the limit", () =>
    withRollback(async (db) => {
      const { variants } = await addProduct(db, {
        name: "&🌸".repeat(100),
        variants: Array.from({ length: 20 }, () => ({
          label: "<".repeat(200),
        })),
      });
      const { id } = await place(db, AZIZA, {
        name: "&".repeat(60),
        note: "<".repeat(500),
        cardText: "🌸".repeat(150),
        items: variants.map((variant) => ({
          variantId: variant.id,
          quantity: 1,
        })),
        total: 2_000_000,
      });
      const { html } = adminMessage(await load(db, id), telegram);
      expect(visibleLength(html)).toBeLessThanOrEqual(4096);
      expect(html).toMatch(/yana \d+ xil mahsulot/);
      // What matters most is complete.
      expect(html).toContain("&lt;".repeat(500));
      expect(html).toContain("🌸".repeat(150));
      expect(html.isWellFormed()).toBe(true);
    }));

  it("shows the card that is set now, with the holder escaped", () =>
    withRollback(async (db) => {
      const { id } = await place(db, AZIZA);
      await db.update(schema.storeSettings).set({
        cardNumber: "9860000011112222",
        cardHolder: "SOTUVCHI <ISMI>",
      });
      const { html, buttons } = customerMessage(await load(db, id), telegram);
      expect(html).toContain("9860 0000 1111 2222");
      expect(html).toContain("SOTUVCHI &lt;ISMI&gt;");
      expect(JSON.stringify(buttons)).toContain("9860000011112222");
    }));

  it("tells the customer nothing internal", () =>
    withRollback(async (db) => {
      const { id, input } = await place(db, AZIZA, { note: "Izoh matni" });
      await moveTo(db, id, "cancelled");
      const order = await load(db, id);
      for (const status of schema.orderStatus.enumValues) {
        const { html, buttons } = customerMessage(
          { ...order, status, cardNumber: null },
          { appUrl: null },
        );
        expect(html).not.toMatch(/Ichki sabab|Izoh matni|Chilonzor/);
        expect(html).not.toContain(input.phone);
        expect(buttons).toEqual([]);
      }
    }));
});

describe("connecting an order", () => {
  const link = (db: TestDb, user: typeof AZIZA | typeof BOBUR, token: string) =>
    linkOrder(db, user, token, telegram);

  it("connects a site order once and answers with its present status", () =>
    withRollback(async (db) => {
      const { id, publicToken, orderNumber } = await place(db, null);
      const payload = startPayload(publicToken);
      expect(payload).toMatch(/^[0-9a-f]{32}$/);
      await moveTo(db, id, "confirmed");

      const answer = await link(db, AZIZA, payload);
      expect(answer?.html).toContain(String(orderNumber));
      expect(answer?.html).toContain("tasdiqlandi");
      expect(JSON.stringify(answer?.buttons)).toContain(publicToken);
      // No old messages, only the ones from now on.
      expect((await rows(db)).map(({ kind }) => kind)).toEqual([
        "admin_new_order",
        "admin_paid",
      ]);
      await moveTo(db, id, "on_the_way");
      expect((await rows(db)).at(-1)).toMatchObject({
        kind: "order_on_the_way",
      });

      expect(await link(db, AZIZA, payload)).not.toBeNull();
      expect(await link(db, BOBUR, payload)).toBeNull();
      const { customerId } = only(await db.select().from(schema.orders));
      expect(customerId).toBe(await saveCustomer(db, AZIZA));
    }));

  it.each([
    "",
    "x",
    "0".repeat(32),
    "z".repeat(32),
    "' or 1=1",
    "0".repeat(64),
    "pay_",
    "pay_x",
    `pay_${"0".repeat(32)}`,
    `pay_${"x".repeat(100)}`,
    "pay_' or 1=1",
  ])("knows no order for %j and saves nobody", (payload) =>
    withRollback(async (db) => {
      expect(await link(db, AZIZA, payload)).toBeNull();
      expect(await db.$count(schema.customers)).toBe(0);
    }));

  it("still finds the order when its guest submits again", () =>
    withRollback(async (db) => {
      const { publicToken, input } = await place(db, null);
      await link(db, AZIZA, startPayload(publicToken));
      expect(
        await createOrder(db, input, GUEST, NOW, telegram),
      ).toMatchObject({ ok: true, value: { publicToken, repeated: true } });
    }));

  it("loses no message when the status changes at the same moment", () =>
    withCommits(async (db) => {
      for (let round = 0; round < 10; round++) {
        await db.delete(schema.payments);
        await db.delete(schema.orders);
        const { id, publicToken } = await place(db, null);
        const [answer] = await Promise.all([
          link(db, AZIZA, startPayload(publicToken)),
          moveTo(db, id, "confirmed"),
        ]);
        const queued = (await rows(db)).some(
          ({ kind }) => kind === "order_confirmed",
        );
        // Either the answer or a message tells about it.
        expect(queued || answer?.html.includes("tasdiqlandi")).toBe(true);
      }
    }));
});

describe("customers", () => {
  it("keeps one row per account, with the latest name", () =>
    withRollback(async (db) => {
      const first = await saveCustomer(db, AZIZA);
      const again = await saveCustomer(db, {
        id: AZIZA.id,
        first_name: " Aziza\u0000 ",
        last_name: "Karimova",
      });
      expect(again).toBe(first);
      expect(only(await db.select().from(schema.customers))).toMatchObject({
        name: "Aziza Karimova",
        telegramUsername: null,
        telegramId: 777,
      });
    }));

  it("lets one new customer send several first orders at once", () =>
    withCommits(async (db) => {
      for (let round = 0; round < 10; round++) {
        const variants = await Promise.all(
          Array.from({ length: 6 }, () => addVariant(db)),
        );
        const user = { id: 1000 + round, first_name: "Yangi" };
        const results = await Promise.all(
          variants.map(async ({ id }) =>
            createOrder(
              db,
              orderInput(id),
              { source: "mini_app", customerId: await saveCustomer(db, user) },
              NOW,
              telegram,
            ),
          ),
        );
        expect(results.every(({ ok }) => ok)).toBe(true);
      }
      expect(await db.$count(schema.customers)).toBe(10);
      expect(await db.$count(schema.telegramMessages)).toBe(120);
    }));

  it("fills the form only from orders made inside Telegram", () =>
    withRollback(async (db) => {
      expect(await getOrderDefaults(db, AZIZA)).toEqual({
        name: "Aziza",
        phone: null,
      });
      // Whoever has the link can connect it, so its phone stays hidden.
      const guest = await place(db, null);
      await link(db, guest.publicToken);
      expect((await getOrderDefaults(db, AZIZA)).phone).toBeNull();

      await place(db, BOBUR);
      const { input } = await place(db, AZIZA);
      expect((await getOrderDefaults(db, AZIZA)).phone).toBe(input.phone);
    }));

  const link = (db: TestDb, token: string) =>
    linkOrder(db, AZIZA, startPayload(token), telegram);
});
