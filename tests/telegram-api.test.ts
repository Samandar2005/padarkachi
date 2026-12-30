import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import * as schema from "@/db/schema";
import { INIT_DATA_HEADER } from "@/lib/telegram";
import { messages } from "@/messages";
import { logIn, saveAdmin } from "@/server/auth";
import { LoginThrottle } from "@/server/login-throttle";
import { getTelegram, webhookSecret } from "@/server/telegram-config";
import { startPayload } from "@/server/telegram-customers";
import {
  FAKE_GROUP,
  FAKE_TOKEN,
  messageUpdate,
  signInitData,
  startFakeApi,
  textUpdate,
  type Call,
  type FakeUser,
  type Reaction,
} from "../scripts/fake-telegram";
import { addVariant, only, orderInput } from "./fixtures";
import { getTestDatabaseUrl, withCommits, type TestDb } from "./test-db";

// The real route handlers with a bot that is on, against a local Bot API.

const jar = vi.hoisted(() => ({ cookies: new Map<string, { value: string }>() }));

// Whatever the real pictures are, and whether they are there.
const pictures = vi.hoisted(() => ({ missing: false }));
vi.mock("@/server/telegram-pictures", () => ({
  readPicture: async (name: string) =>
    pictures.missing ? null : Buffer.from(`picture ${name}`),
}));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => jar.cookies.get(name) }),
}));

let react: (call: Call) => Reaction = () => null;
const api = await startFakeApi({ react: (call) => react(call) });

// Before anything reads the environment, which happens once.
vi.stubEnv("DATABASE_URL", getTestDatabaseUrl());
vi.stubEnv("TELEGRAM_BOT_TOKEN", FAKE_TOKEN);
vi.stubEnv("TELEGRAM_ADMIN_CHAT_ID", String(FAKE_GROUP));
vi.stubEnv("TELEGRAM_API_ROOT", api.root);
vi.stubEnv("APP_URL", "https://shop.test");
vi.stubEnv("PAYMENT_CARD_NUMBER", "8600 1234 1234 1234");
vi.stubEnv("PAYMENT_CARD_HOLDER", "NAMUNA EGASI");

const server = await import("@/server/telegram");
const { POST: webhook } = await import("@/app/api/telegram/webhook/route");
const { GET: me } = await import("@/app/api/telegram/me/route");
const { POST: order } = await import("@/app/api/orders/route");
const { GET: publicOrder } = await import("@/app/api/orders/[token]/route");
const { POST: orderStatus } = await import(
  "@/app/api/admin/orders/[id]/status/route"
);

const { POST: payment } = await import(
  "@/app/api/admin/orders/[id]/payment/route"
);

const telegram = getTelegram();
if (!telegram) throw new Error("The bot is off");
const SECRET = webhookSecret(telegram);
const AZIZA: FakeUser = { id: 777, first_name: "Aziza", username: "aziza" };
const BOBUR: FakeUser = { id: 888, first_name: "Bobur" };

let log: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  react = () => null;
  pictures.missing = false;
  api.calls.length = 0;
  // Every test starts like a server that has just come up.
  const server = globalThis as Record<string, unknown>;
  delete server.__padarkaTelegram;
  delete server.__padarkaPictures;
  log = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  const logged = JSON.stringify(log.mock.calls);
  expect(logged).not.toContain(FAKE_TOKEN);
  expect(logged).not.toContain("hash=");
  log.mockRestore();
});
afterAll(async () => {
  await getDb().$client.end();
  await api.close();
  vi.unstubAllEnvs();
});

const context = undefined as never;
let lastAddress = 0;

function post(body: unknown, headers: Record<string, string> = {}) {
  return new Request("https://shop.test/api", {
    method: "POST",
    headers: {
      host: "shop.test",
      origin: "https://shop.test",
      "content-type": "application/json",
      "x-forwarded-for": `198.51.100.${++lastAddress}`,
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

const update = (body: unknown, secret: string | null = SECRET) =>
  webhook(
    new Request("https://shop.test/api/telegram/webhook", {
      method: "POST",
      headers: secret ? { "x-telegram-bot-api-secret-token": secret } : {},
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );

const tomorrow = () => new Date(Date.now() + 86_400_000).toISOString();
const signedBy = (user: FakeUser, hoursOld = 0) => ({
  [INIT_DATA_HEADER]: signInitData(FAKE_TOKEN, user, {
    signedAt: new Date(Date.now() - hoursOld * 3_600_000),
  }),
});

async function submit(input: unknown, headers = {}) {
  const response = await order(post(input, headers), context);
  return { code: response.status, body: await response.json() };
}

/** Everything sent to one chat, once there is as much as expected. */
async function sentTo(chat: number, count = 1) {
  const texts = () =>
    api.sent().filter(({ chat_id }) => chat_id === chat);
  await vi.waitFor(() => expect(texts()).toHaveLength(count));
  return texts();
}
const settled = () => new Promise((resolve) => setTimeout(resolve, 100));

const orders = (db: TestDb) => db.select().from(schema.orders);

describe("orders from the Mini App", () => {
  it("belong to the customer, and both sides get a message", () =>
    withCommits(async (db) => {
      const variant = await addVariant(db);
      const input = orderInput(variant.id, { pickupAt: tomorrow() });
      const first = await submit(input, signedBy(AZIZA));
      expect(first.code).toBe(201);
      const customer = only(await db.select().from(schema.customers));
      expect(customer).toMatchObject({ telegramId: 777, name: "Aziza" });
      expect(only(await orders(db))).toMatchObject({
        source: "mini_app",
        customerId: customer.id,
      });
      expect(only(await sentTo(AZIZA.id)).text).toContain("qabul qilindi");
      expect(only(await sentTo(FAKE_GROUP)).text).toContain(input.phone);

      // A repeat with data signed later is still the same customer.
      const again = await submit(input, signedBy(AZIZA, 5));
      expect(again).toEqual({ code: 200, body: first.body });
      await settled();
      expect(api.sent()).toHaveLength(2);

      const shown = await publicOrder(new Request("https://shop.test"), {
        params: Promise.resolve({ token: first.body.publicToken }),
      });
      const body = await shown.json();
      expect(body.telegram).toBe(true);
      expect(body).not.toHaveProperty("orderCode");
      expect(JSON.stringify(body)).not.toMatch(/777|Aziza|aziza/);
    }));

  it("are refused with bad data, never taken as a guest's", () =>
    withCommits(async (db) => {
      const variant = await addVariant(db);
      const input = orderInput(variant.id, { pickupAt: tomorrow() });
      const forged = signInitData(`2${FAKE_TOKEN}`, AZIZA);
      for (const initData of [
        "",
        "x",
        forged,
        signedBy(AZIZA, 25)[INIT_DATA_HEADER] ?? "",
      ]) {
        expect(
          await submit(input, { [INIT_DATA_HEADER]: initData }),
        ).toEqual({
          code: 401,
          body: {
            error: {
              code: "telegram_login_failed",
              message: messages.errors.telegram_login_failed,
            },
          },
        });
      }
      expect(await orders(db)).toEqual([]);
      expect(await db.$count(schema.customers)).toBe(0);
    }));

  it("sent without an answer are found again after the shop is reopened", () =>
    withCommits(async (db) => {
      const variant = await addVariant(db);
      const input = orderInput(variant.id, { pickupAt: tomorrow() });
      // The order was made, but its answer got lost.
      const lost = await submit(input, signedBy(AZIZA));
      // A day later the page may no longer speak for the customer...
      expect((await submit(input, signedBy(AZIZA, 30))).code).toBe(401);
      // ...and the reopened one finds the order.
      expect(await submit(input, signedBy(AZIZA))).toEqual({
        code: 200,
        body: lost.body,
      });
      expect(await orders(db)).toHaveLength(1);
      await sentTo(FAKE_GROUP);
    }));

  it("of a guest stay a guest's", () =>
    withCommits(async (db) => {
      const variant = await addVariant(db);
      await submit(orderInput(variant.id, { pickupAt: tomorrow() }));
      expect(only(await orders(db))).toMatchObject({
        source: "web",
        customerId: null,
      });
      await sentTo(FAKE_GROUP);
      expect(api.sent()).toHaveLength(1);
    }));

  it("are taken at once while Telegram does not answer", () =>
    withCommits(async (db) => {
      react = () => "drop";
      const variant = await addVariant(db);
      const input = orderInput(variant.id, { pickupAt: tomorrow() });
      expect((await submit(input, signedBy(AZIZA))).code).toBe(201);
      await vi.waitFor(async () =>
        expect(
          await db.select().from(schema.telegramMessages),
        ).toContainEqual(expect.objectContaining({ error: "unreachable" })),
      );
    }));

  it("fill the form with the customer's own data only", () =>
    withCommits(async (db) => {
      const ask = async (headers = {}) => {
        const response = await me(
          new Request("https://shop.test", { headers }),
          context,
        );
        expect(response.headers.get("cache-control")).toBe("no-store");
        return { code: response.status, body: await response.json() };
      };
      const variant = await addVariant(db);
      const input = orderInput(variant.id, { pickupAt: tomorrow() });
      await submit(input, signedBy(AZIZA));
      expect(await ask(signedBy(AZIZA))).toEqual({
        code: 200,
        body: { name: "Aziza", phone: input.phone },
      });
      expect((await ask(signedBy(BOBUR))).body).toEqual({
        name: "Bobur",
        phone: null,
      });
      expect((await ask()).code).toBe(401);
      expect((await ask(signedBy(AZIZA, 25))).code).toBe(401);
      await sentTo(FAKE_GROUP);
    }));

  it("announce the admin's click", () =>
    withCommits(async (db) => {
      const credentials = { login: "egasi", password: crypto.randomUUID() };
      await saveAdmin(db, { ...credentials, name: "Egasi" });
      const session = await logIn(db, credentials, {
        ip: "test",
        throttle: new LoginThrottle(),
      });
      if (!session.ok) throw new Error("Not signed in");
      jar.cookies.set("padarka_admin", { value: session.value.token });

      const variant = await addVariant(db);
      await submit(
        orderInput(variant.id, { pickupAt: tomorrow() }),
        signedBy(AZIZA),
      );
      await sentTo(AZIZA.id);
      const { id } = only(await orders(db));
      const params = () => ({ params: Promise.resolve({ id: String(id) }) });
      const paid = await payment(
        post({ action: "approve", receiptId: null }),
        params(),
      );
      expect(paid.status).toBe(200);
      expect(await paid.json()).toEqual({ payment: "paid" });
      expect((await sentTo(AZIZA.id, 2))[1]?.text).toContain("tasdiqlandi");
      const response = await orderStatus(post({ to: "on_the_way" }), params());
      expect(response.status).toBe(200);
      expect((await sentTo(AZIZA.id, 3))[2]?.text).toContain("kuryer yo‘lda");
    }));
});

describe("the webhook", () => {
  it("answers only to Telegram", async () => {
    const start = textUpdate(AZIZA, "/start");
    for (const secret of [null, "", "x", SECRET.toUpperCase(), FAKE_TOKEN]) {
      expect((await update(start, secret)).status).toBe(401);
    }
    await settled();
    expect(api.calls).toEqual([]);
  });

  it("never asks for a bad update again", async () => {
    for (const body of [
      "",
      "{",
      "null",
      "[]",
      '"x"',
      "{}",
      { update_id: 1 },
      { update_id: 2, message: {} },
      { update_id: 3, message: { chat: { type: "private" }, text: 5 } },
      "x".repeat(200_000),
    ]) {
      expect((await update(body)).status).toBe(200);
    }
    await settled();
    expect(api.sent()).toEqual([]);
  });

  it("takes a long text in Cyrillic", async () => {
    const long = JSON.stringify(textUpdate(AZIZA, "я".repeat(4096))).replace(
      /я/g,
      "\\u044f",
    );
    await update(long);
    await sentTo(AZIZA.id);
  });

  it("greets, with a button that opens the shop, and only once", async () => {
    const start = textUpdate(AZIZA, "/start");
    await update(start);
    await update(start);
    expect(only(await sentTo(AZIZA.id))).toMatchObject({
      text: messages.telegram.bot.greeting,
      reply_markup: {
        inline_keyboard: [[{ web_app: { url: "https://shop.test/" } }]],
      },
    });
    await settled();
    expect(api.sent()).toHaveLength(1);
  });

  it("uploads a picture once, and does without a missing or refused one", async () => {
    const start = async () => {
      await update(textUpdate(AZIZA, "/start"));
      return (await sentTo(AZIZA.id, api.sent().length + 1)).at(-1);
    };
    const first = await start();
    expect(first?.photo).toEqual({ upload: "salom.jpg", size: 13 });
    const second = await start();
    expect(second?.photo).toBe(`sent-${first?.message_id}`);

    react = ({ method }) =>
      method === "sendPhoto"
        ? { error_code: 400, description: "Bad Request: wrong file identifier" }
        : null;
    await update(textUpdate(AZIZA, "/start"));
    const refused = (await sentTo(AZIZA.id, 4)).at(-1);
    expect(refused).not.toHaveProperty("photo");
    expect(refused?.text).toBe(messages.telegram.bot.greeting);

    pictures.missing = true;
    await update(textUpdate(AZIZA, "/start"));
    const without = (await sentTo(AZIZA.id, 5)).at(-1);
    expect(without).not.toHaveProperty("photo");
    expect(without).toMatchObject({
      reply_markup: { inline_keyboard: [[{ web_app: {} }]] },
    });
  });

  it("gives a hint to everything else in a private chat", async () => {
    await update(textUpdate(AZIZA, "Salom"));
    await update(textUpdate(AZIZA, "/id"));
    await update(messageUpdate(AZIZA, undefined, { sticker: {} }));
    const sent = await sentTo(AZIZA.id, 3);
    for (const { text } of sent) expect(text).toBe(messages.telegram.bot.hint);
  });

  it("says nothing in a group but its id", async () => {
    for (const text of ["Salom", "/start", "/start abc", "/id@boshqa_bot"]) {
      await update(textUpdate(AZIZA, text, -100555));
    }
    await update(textUpdate(AZIZA, "/id", -100555));
    await update(textUpdate(AZIZA, "/id@padarka_fake_bot", -100555));
    for (const { text } of await sentTo(-100555, 2)) {
      expect(text).toContain("<code>-100555</code>");
    }
    await settled();
    expect(api.sent()).toHaveLength(2);
  });

  it("connects an order to the first account only", () =>
    withCommits(async (db) => {
      const variant = await addVariant(db);
      const { body } = await submit(
        orderInput(variant.id, { pickupAt: tomorrow() }),
      );
      const start = `/start ${startPayload(body.publicToken)}`;
      await update(textUpdate(AZIZA, start));
      expect(only(await sentTo(AZIZA.id)).text).toContain(
        String(body.orderNumber),
      );
      await update(textUpdate(BOBUR, start));
      expect(only(await sentTo(BOBUR.id)).text).toBe(
        messages.telegram.bot.greeting,
      );
      const customer = only(await db.select().from(schema.customers));
      expect(customer.telegramId).toBe(AZIZA.id);
      expect(only(await orders(db)).customerId).toBe(customer.id);
      await sentTo(FAKE_GROUP);
    }));

  it("sends what was waiting for the permission to write", () =>
    withCommits(async (db) => {
      react = ({ payload }) =>
        payload.chat_id === AZIZA.id
          ? { error_code: 403, description: "Forbidden: bot can't initiate" }
          : null;
      const variant = await addVariant(db);
      await submit(
        orderInput(variant.id, { pickupAt: tomorrow() }),
        signedBy(AZIZA),
      );
      await sentTo(FAKE_GROUP);
      react = () => null;
      await update(
        messageUpdate(AZIZA, undefined, {
          write_access_allowed: { from_request: true },
        }),
      );
      const sent = await sentTo(AZIZA.id, 2);
      expect(sent[1]?.text).toContain("qabul qilindi");
      await vi.waitFor(async () =>
        expect(
          await db.$count(
            schema.telegramMessages,
            eq(schema.telegramMessages.status, "sent"),
          ),
        ).toBe(2),
      );
    }));

  it("survives a Telegram that does not answer", async () => {
    react = () => "drop";
    expect((await update(textUpdate(AZIZA, "/start"))).status).toBe(200);
    await vi.waitFor(() => expect(log).toHaveBeenCalled());
  });
});

describe("the start of the server", () => {
  it("sets the bot up, sends what is waiting, and shows the link", () =>
    withCommits(async () => {
      expect(server.botLink()).toBeNull();
      server.startTelegram();
      server.startTelegram();
      await vi.waitFor(() =>
        expect(api.calls.map(({ method }) => method)).toEqual([
          "getMe",
          "setWebhook",
          "setChatMenuButton",
          "setMyCommands",
          "setMyDescription",
          "setMyShortDescription",
          "setMyProfilePhoto",
        ]),
      );
      expect(api.calls[1]?.payload).toEqual({
        url: "https://shop.test/api/telegram/webhook",
        secret_token: SECRET,
        allowed_updates: ["message", "callback_query"],
      });
      expect(SECRET).toMatch(/^[\w-]{1,256}$/);
      expect(api.calls[2]?.payload).toMatchObject({
        menu_button: { type: "web_app", web_app: { url: "https://shop.test/" } },
      });
      expect(server.botLink()).toBe("https://t.me/padarka_fake_bot");
    }));

  it("sets the rest up when one thing fails, and tries only that again", () =>
    withCommits(async (db) => {
      react = ({ method }) =>
        method === "setChatMenuButton"
          ? { error_code: 500, description: "Internal Server Error" }
          : null;
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      try {
        server.startTelegram();
        const count = (name: string) =>
          api.calls.filter(({ method }) => method === name).length;
        const until = async (done: () => boolean) => {
          while (!done()) await new Promise((next) => setImmediate(next));
        };
        await until(() => count("setMyProfilePhoto") === 1);
        expect(count("setWebhook")).toBe(1);
        expect(await server.getTelegramStatus()).toMatchObject({
          setupFailure: "unreachable",
        });
        react = () => null;
        // The photo is the last step; the next attempt is planned after it.
        while (!only(await db.select().from(schema.storeSettings)).botPhoto) {
          await new Promise((next) => setImmediate(next));
        }
        for (let i = 0; i < 50; i++) {
          await new Promise((next) => setImmediate(next));
        }
        await vi.advanceTimersByTimeAsync(5_000);
        await until(() => count("setChatMenuButton") === 2);
        expect(count("setWebhook")).toBe(1);
        expect(count("setMyProfilePhoto")).toBe(1);
      } finally {
        vi.useRealTimers();
      }
    }));

  it("gives the bot its profile photo once, not at every start", () =>
    withCommits(async (db) => {
      const photos = () =>
        api.calls.filter(({ method }) => method === "setMyProfilePhoto");
      server.startTelegram();
      await vi.waitFor(async () => {
        const [shop] = await db.select().from(schema.storeSettings);
        expect(shop?.botPhoto).toMatch(/^1000000001:[0-9a-f]{64}$/);
      });
      expect(only(photos()).payload.photo).toMatchObject({ type: "static" });

      delete (globalThis as Record<string, unknown>).__padarkaTelegram;
      api.calls.length = 0;
      server.startTelegram();
      await vi.waitFor(() =>
        expect(api.calls.at(-1)?.method).toBe("setMyShortDescription"),
      );
      await settled();
      expect(photos()).toEqual([]);
    }));

  it("says what fits Telegram's limits", () => {
    const { bot } = messages.telegram;
    expect(bot.description.length).toBeLessThanOrEqual(512);
    expect(bot.shortDescription.length).toBeLessThanOrEqual(120);
    const notices = [bot.receipt.fileLost, bot.receipt.notNeeded];
    for (const text of [...notices, bot.admin.strangers, bot.admin.gone]) {
      expect(text.length).toBeLessThanOrEqual(200);
    }
    for (const text of [bot.receipt.placeholder, bot.admin.reasonPlaceholder]) {
      expect(text.length).toBeLessThanOrEqual(64);
    }
  });

  it("tries again later when Telegram is away", () =>
    withCommits(async () => {
      react = () => "drop";
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      try {
        server.startTelegram();
        const attempts = () =>
          api.calls.filter(({ method }) => method === "getMe").length;
        const until = async (count: number) => {
          while (attempts() < count || log.mock.calls.length < count) {
            await new Promise((resolve) => setImmediate(resolve));
          }
        };
        await until(1);
        await vi.advanceTimersByTimeAsync(5_000);
        await until(2);
        // The pause has grown.
        await vi.advanceTimersByTimeAsync(5_000);
        expect(attempts()).toBe(2);
        react = () => null;
        await vi.advanceTimersByTimeAsync(5_000);
        await until(2);
      } finally {
        vi.useRealTimers();
      }
      await vi.waitFor(() => expect(server.botLink()).not.toBeNull());
    }));

  it("tells the owner how it is going", () =>
    withCommits(async (db) => {
      server.startTelegram();
      await vi.waitFor(() => expect(server.botLink()).not.toBeNull());
      expect(await server.getTelegramStatus()).toEqual({
        username: "padarka_fake_bot",
        hasAppUrl: true,
        setupFailure: null,
        group: { state: "on" },
        failures: [],
      });

      react = ({ method }) =>
        method === "sendMessage" || method === "getChatMember"
          ? { error_code: 403, description: "Forbidden: bot was kicked" }
          : null;
      const variant = await addVariant(db);
      await submit(orderInput(variant.id, { pickupAt: tomorrow() }));
      await vi.waitFor(async () =>
        expect(await server.getTelegramStatus()).toMatchObject({
          group: { state: "missing" },
          failures: [{ toAdmins: true, error: "blocked", count: 1 }],
        }),
      );

      react = () => ({
        error_code: 400,
        description: "Bad Request: upgraded",
        parameters: { migrate_to_chat_id: -100777 },
      });
      expect(await server.getTelegramStatus()).toMatchObject({
        group: { state: "moved", id: -100777 },
      });
      react = () => "drop";
      expect(await server.getTelegramStatus()).toMatchObject({
        group: { state: "unknown" },
      });
    }));
});
