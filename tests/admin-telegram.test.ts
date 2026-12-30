import { and, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import * as schema from "@/db/schema";
import { messages } from "@/messages";
import {
  connectAdmin,
  createLinkCode,
  disconnectAdmin,
  getAdminTelegram,
} from "@/server/admin-telegram";
import { getSessionAdmin, logInWithTelegram, saveAdmin } from "@/server/auth";
import { fileKind } from "@/server/receipt-file";
import {
  documentOf,
  FAKE_TOKEN,
  photoOf,
  samplePdf,
  type FakeUser,
} from "../scripts/fake-telegram";
import { addAdmin, NOW, only } from "./fixtures";
import { after, placeFrom, sendReceipt } from "./payment-fixtures";
import { openShop, settled, signedBy } from "./telegram-shop";
import { withCommits, withRollback, type TestDb } from "./test-db";

// Admins and their own Telegram accounts: connecting, signing in, and the files
// of receipts.

const jar = vi.hoisted(() => ({
  cookies: new Map<string, { value: string; options?: object }>(),
}));

vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => jar.cookies.get(name),
    set: (name: string, value: string, options: object) =>
      jar.cookies.set(name, { value, options }),
  }),
}));
vi.mock("@/server/telegram-pictures", () => ({ readPicture: async () => null }));

const shop = await openShop({ group: false });
const { api, control, say, lastTo, sentTo } = shop;
const text = messages.telegram.bot;

const link = await import("@/app/api/admin/telegram/link/route");
const { POST: login } = await import("@/app/api/admin/telegram/login/route");
const { POST: logout } = await import("@/app/api/admin/logout/route");
const { GET: me } = await import("@/app/api/admin/me/route");
const { GET: file } = await import("@/app/api/admin/receipts/[id]/file/route");

const EGASI: FakeUser = { id: 601, first_name: "Egasi", username: "egasi" };
const BEGONA: FakeUser = { id: 602, first_name: "Begona" };
const COOKIE = "padarka_admin_telegram";

beforeEach(() => {
  shop.reset();
  jar.cookies.clear();
});
afterAll(async () => {
  await getDb().$client.end();
  await api.close();
  vi.unstubAllEnvs();
});

let lastAddress = 0;
const post = (headers: Record<string, string> = {}, method = "POST") =>
  new Request("https://shop.test/api", {
    method,
    headers: {
      host: "shop.test",
      origin: "https://shop.test",
      "x-forwarded-for": `203.0.113.${++lastAddress}`,
      ...headers,
    },
  });
const context = undefined as never;

async function answer(response: Promise<Response>) {
  const { status: code, ...rest } = await response.then(async (value) => ({
    status: value.status,
    body: await value.json(),
  }));
  return { code, ...rest };
}

const refusal = (code: string) => ({
  error: { code, message: messages.errors[code as "unauthorized"] },
});

async function connect(db: TestDb, adminId: number, user = EGASI, now = NOW) {
  return connectAdmin(db, user, await createLinkCode(db, adminId, now), now);
}

async function signIn(db: TestDb, adminId: number) {
  const result = await logInWithTelegram(db, EGASI);
  if (!result.ok) throw new Error(result.error.code);
  expect(result.value.admin.id).toBe(adminId);
  jar.cookies.set(COOKIE, { value: result.value.token });
}

describe("the link that connects an admin", () => {
  it("works once, for ten minutes, and is stored as a hash", () =>
    withRollback(async (db) => {
      const { id } = await addAdmin(db);
      const code = await createLinkCode(db, id, NOW);
      expect(code).toMatch(/^[\w-]{32}$/);
      const stored = only(await db.select().from(schema.adminLinkCodes));
      expect(JSON.stringify(stored)).not.toContain(code);
      expect(await connectAdmin(db, EGASI, "x", NOW)).toBeNull();
      expect(await connectAdmin(db, EGASI, code, after(10))).toBeNull();
      expect(await connectAdmin(db, EGASI, code, after(9.9))).toMatchObject({
        admin: { id },
        previous: null,
      });
      expect(await getAdminTelegram(db, id)).toEqual({
        connected: true,
        username: "egasi",
      });
      expect(await connectAdmin(db, BEGONA, code, NOW)).toBeNull();
    }));

  it("stops working when a newer one is made or the admin is disabled", () =>
    withRollback(async (db) => {
      const { id } = await addAdmin(db);
      const old = await createLinkCode(db, id, NOW);
      const code = await createLinkCode(db, id, NOW);
      expect(await connectAdmin(db, EGASI, old, NOW)).toBeNull();
      await db.update(schema.admins).set({ isActive: false });
      expect(await connectAdmin(db, EGASI, code, NOW)).toBeNull();
      expect((await getAdminTelegram(db, id)).connected).toBe(false);
    }));

  it("moves an account to another admin, and an admin to another account", () =>
    withRollback(async (db) => {
      const first = await addAdmin(db, "bir");
      const second = await addAdmin(db, "ikki");
      await connect(db, first.id);
      expect(await connect(db, second.id)).toMatchObject({ previous: null });
      expect((await getAdminTelegram(db, first.id)).connected).toBe(false);
      expect(await connect(db, second.id, BEGONA)).toMatchObject({
        previous: EGASI.id,
      });
      expect(await getAdminTelegram(db, second.id)).toEqual({
        connected: true,
        username: null,
      });
    }));

  it("lets in only one of two who use it at once", () =>
    withCommits(async (db) => {
      const { id } = await addAdmin(db);
      for (let round = 0; round < 5; round++) {
        const code = await createLinkCode(db, id);
        const results = await Promise.all(
          [EGASI, BEGONA].map((user) => connectAdmin(db, user, code)),
        );
        expect(results.filter(Boolean)).toHaveLength(1);
      }
    }));

  it("goes from the panel to the bot, whose menu then opens the panel", () =>
    withCommits(async (db) => {
      const admin = await addAdmin(db);
      await db.update(schema.admins).set({ telegramId: EGASI.id });
      await signIn(db, admin.id);
      // The bot has not been heard of yet.
      expect(await answer(link.POST(post(), context))).toEqual({
        code: 409,
        body: refusal("telegram_off"),
      });
      await say(EGASI, "/start");
      await lastTo(EGASI.id, 1);

      const { code, body } = await answer(link.POST(post(), context));
      expect(code).toBe(200);
      const payload = /^https:\/\/t\.me\/padarka_fake_bot\?start=(admin_[\w-]{32})$/.exec(
        body.url,
      )?.[1];
      expect(payload).toBeDefined();
      // Nowhere but in a private chat.
      await say(BEGONA, `/start ${payload}`, -100555);
      await settled();
      expect(sentTo(-100555)).toEqual([]);

      await say(BEGONA, `/start ${payload}`);
      expect((await lastTo(BEGONA.id, 1)).text).toBe(
        text.admin.connected("Test admin"),
      );
      const menus = (chat: number) =>
        api.calls.flatMap(({ method, payload: sent }) =>
          method === "setChatMenuButton" && sent.chat_id === chat
            ? (sent.menu_button as { type: string }).type
            : [],
        );
      await vi.waitFor(() => {
        expect(menus(BEGONA.id)).toEqual(["web_app"]);
        // The account that was connected before is an ordinary one again.
        expect(menus(EGASI.id)).toEqual(["web_app", "default"]);
      });
      // So is the session that it had.
      expect((await answer(link.POST(post(), context))).code).toBe(401);

      await say(BEGONA, `/start ${payload}`);
      expect((await lastTo(BEGONA.id, 2)).text).toBe(text.admin.badLink);
    }));
});

describe("signing in inside Telegram", () => {
  it("opens a session with a cookie that works in a frame", () =>
    withCommits(async (db) => {
      const { id } = await addAdmin(db);
      await connect(db, id);
      expect(await answer(login(post(signedBy(EGASI)), context))).toEqual({
        code: 200,
        body: { name: "Test admin" },
      });
      const cookie = jar.cookies.get(COOKIE);
      expect(cookie?.options).toEqual({
        httpOnly: true,
        sameSite: "none",
        secure: true,
        partitioned: true,
        path: "/",
        expires: expect.any(Date),
      });
      expect(jar.cookies.has("padarka_admin")).toBe(false);
      const whoAmI = () => answer(me(new Request("https://shop.test"), context));
      expect((await whoAmI()).code).toBe(200);

      await logout(post(), context);
      expect(jar.cookies.get(COOKIE)).toMatchObject({
        value: "",
        options: { maxAge: 0, partitioned: true },
      });
      if (cookie) jar.cookies.set(COOKIE, cookie);
      expect((await whoAmI()).code).toBe(401);
    }));

  it("accepts either cookie when the other one is out of date", () =>
    withCommits(async (db) => {
      const { id } = await addAdmin(db);
      await connect(db, id);
      await signIn(db, id);
      jar.cookies.set("padarka_admin", { value: "old" });
      expect((await me(new Request("https://shop.test"), context)).status).toBe(
        200,
      );
    }));

  it("is refused without genuine and fresh data", () =>
    withCommits(async (db) => {
      const { id } = await addAdmin(db);
      await connect(db, id);
      const forged = signedBy({ ...EGASI, id: 601 });
      for (const headers of [
        {},
        signedBy(EGASI, 61),
        Object.fromEntries(
          Object.entries(forged).map(([name, value]) => [
            name,
            value.replace(/hash=./, "hash=z"),
          ]),
        ),
      ]) {
        expect(await answer(login(post(headers), context))).toEqual({
          code: 401,
          body: refusal("telegram_login_failed"),
        });
      }
      expect(jar.cookies.size).toBe(0);
    }));

  it("is refused to a stranger, whose menu becomes the usual one", () =>
    withCommits(async (db) => {
      await addAdmin(db);
      // The username is that of an admin; only the id counts.
      const pretender = { ...BEGONA, username: "admin" };
      expect(await answer(login(post(signedBy(pretender)), context))).toEqual({
        code: 403,
        body: refusal("not_an_admin"),
      });
      expect(jar.cookies.size).toBe(0);
      await vi.waitFor(() =>
        expect(api.calls).toContainEqual({
          method: "setChatMenuButton",
          payload: { chat_id: BEGONA.id, menu_button: { type: "default" } },
        }),
      );
    }));

  it("is refused to another site, and limited", () =>
    withCommits(async () => {
      const evil = { ...signedBy(EGASI), origin: "https://evil.test" };
      expect((await answer(login(post(evil), context))).code).toBe(403);
      const from = { "x-forwarded-for": "198.51.100.77" };
      for (let i = 0; i < 20; i++) {
        expect((await login(post(from), context)).status).toBe(401);
      }
      const refused = await login(post(from), context);
      expect(refused.status).toBe(429);
      expect(Number(refused.headers.get("retry-after"))).toBeGreaterThan(0);
    }));

  it.each(["disconnecting", "disabling", "a new password"])(
    "ends at once by %s",
    (how) =>
      withCommits(async (db) => {
        const admin = await addAdmin(db);
        await connect(db, admin.id);
        const session = await logInWithTelegram(db, EGASI);
        if (!session.ok) throw new Error("Not signed in");
        const { token } = session.value;
        expect(await getSessionAdmin(db, token)).not.toBeNull();
        await createLinkCode(db, admin.id);

        if (how === "disconnecting") {
          jar.cookies.set(COOKIE, { value: token });
          expect(await answer(link.DELETE(post({}, "DELETE"), context))).toEqual({
            code: 200,
            body: { status: "ok" },
          });
          await vi.waitFor(() =>
            expect(api.calls.map(({ method }) => method)).toEqual([
              "setChatMenuButton",
              "deleteMyCommands",
            ]),
          );
        } else if (how === "disabling") {
          await db.update(schema.admins).set({ isActive: false });
        } else {
          await saveAdmin(db, {
            login: admin.login,
            name: "Yangi ism",
            password: crypto.randomUUID(),
          });
        }
        expect(await getSessionAdmin(db, token)).toBeNull();
        expect(await logInWithTelegram(db, EGASI)).toEqual({
          ok: false,
          error: { code: "not_an_admin" },
        });
        if (how === "disabling") return;
        expect(await db.$count(schema.adminLinkCodes)).toBe(0);
        expect((await getAdminTelegram(db, admin.id)).connected).toBe(false);
        // A session from before does not come back with the connection.
        await connect(db, admin.id);
        expect(await getSessionAdmin(db, token)).toBeNull();
      }),
  );

  it("disconnecting leaves sessions of the password form alone", () =>
    withRollback(async (db) => {
      const { id } = await addAdmin(db);
      await connect(db, id);
      await db.insert(schema.adminSessions).values({
        adminId: id,
        tokenHash: "browser",
        expiresAt: after(1000),
      });
      await logInWithTelegram(db, EGASI, NOW);
      expect(await disconnectAdmin(db, id)).toBe(EGASI.id);
      expect(await disconnectAdmin(db, id)).toBeNull();
      expect(
        only(await db.select().from(schema.adminSessions)).tokenHash,
      ).toBe("browser");
    }));
});

describe("the file of a receipt", () => {
  const JPEG = Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
    Buffer.alloc(100_000, 7),
  ]);

  async function prepare(db: TestDb, content: Buffer | null, fileId = "chek") {
    const { id } = await addAdmin(db);
    await connect(db, id);
    await signIn(db, id);
    const order = await placeFrom(db);
    const receipt = await sendReceipt(db, order.id, {
      file: {
        kind: "photo",
        isDocument: false,
        fileId,
        fileUniqueId: fileId,
        fileSize: 1,
      },
    });
    if (content) control.files.set(fileId, content);
    const show = (receiptId: number | string = receipt.id) =>
      file(new Request("https://shop.test/api"), {
        params: Promise.resolve({ id: String(receiptId) }),
      });
    return { order, receipt, show };
  }

  it("is passed on whole, for the eyes of the admin only", () =>
    withCommits(async (db) => {
      const { order, show } = await prepare(db, JPEG);
      const response = await show();
      expect(response.status).toBe(200);
      expect(Object.fromEntries(response.headers)).toEqual({
        "content-type": "image/jpeg",
        "content-disposition": `inline; filename="chek-${order.orderNumber}.jpg"`,
        "cache-control": "private, no-store",
        "content-security-policy": expect.stringContaining("sandbox"),
        "cross-origin-resource-policy": "same-origin",
        "x-content-type-options": "nosniff",
      });
      expect(Buffer.from(await response.arrayBuffer()).equals(JPEG)).toBe(true);
      jar.cookies.clear();
      expect((await show()).status).toBe(401);
    }));

  it("is what its content says", () => {
    const kind = (data: Buffer | string) =>
      fileKind(Buffer.from(data as string, "latin1"))?.type;
    expect(fileKind(samplePdf())?.type).toBe("application/pdf");
    expect(kind("\x89PNG\r\n\x1a\n....")).toBe("image/png");
    expect(kind("RIFF....WEBPVP8 ")).toBe("image/webp");
    expect(kind("....ftypheic")).toBe("image/heic");
    for (const other of [
      "",
      "\xff\xd8",
      "<svg xmlns='http://www.w3.org/2000/svg'/>",
      "<!doctype html>",
      " %PDF-1.4",
      "GIF89a",
      "RIFF....WAVE",
    ]) {
      expect(kind(other)).toBeUndefined();
    }
  });

  it.each([
    ["a web page", Buffer.from("<script>alert(1)</script>")],
    ["nothing", Buffer.alloc(0)],
    ["a file that is gone", null],
  ])("is not shown when it is %s", (_name, content) =>
    withCommits(async (db) => {
      const log = vi.spyOn(console, "error").mockImplementation(() => {});
      const { show } = await prepare(db, content);
      const response = await show();
      expect(response.status).toBe(502);
      expect(await response.json()).toEqual(refusal("receipt_unavailable"));
      expect(JSON.stringify(log.mock.calls)).not.toContain(FAKE_TOKEN);
      log.mockRestore();
    }),
  );

  it("tells nothing about the bot when Telegram fails", () =>
    withCommits(async (db) => {
      const log = vi.spyOn(console, "error").mockImplementation(() => {});
      const { show } = await prepare(db, JPEG);
      control.react = ({ method }) => (method === "getFile" ? "drop" : null);
      const response = await show();
      expect(response.status).toBe(502);
      const shown = JSON.stringify([await response.json(), log.mock.calls]);
      expect(shown).not.toContain(FAKE_TOKEN);
      expect(shown).not.toContain(api.root);
      log.mockRestore();
    }));

  it("stops at 20 MB", () =>
    withCommits(async (db) => {
      const log = vi.spyOn(console, "error").mockImplementation(() => {});
      const large = Buffer.concat([JPEG, Buffer.alloc(20 * 1024 * 1024)]);
      const { show } = await prepare(db, large);
      await expect((await show()).arrayBuffer()).rejects.toThrow();
      expect(JSON.stringify(log.mock.calls)).not.toContain(FAKE_TOKEN);
      log.mockRestore();
    }), 15_000);

  it("is 404 when there is no such receipt", () =>
    withCommits(async (db) => {
      const { show } = await prepare(db, JPEG);
      for (const id of [0, "abc", 2 ** 31, 999_999]) {
        const response = await show(id);
        expect(response.status).toBe(404);
        expect(await response.json()).toEqual(refusal("receipt_not_found"));
      }
    }));
});

it("the owner can order with the account of the admin", () =>
  withCommits(async (db) => {
    const { id } = await addAdmin(db);
    await connect(db, id);
    await placeFrom(db, EGASI);
    await shop.send(EGASI, photoOf("chek"));
    await vi.waitFor(async () =>
      expect(await db.$count(schema.receipts)).toBe(1),
    );
    await shop.send(EGASI, documentOf("ikkinchi"));
    await vi.waitFor(async () =>
      expect(
        await db.$count(
          schema.receipts,
          and(
            eq(schema.receipts.state, "waiting"),
            eq(schema.receipts.kind, "pdf"),
          ),
        ),
      ).toBe(1),
    );
    await settled();
  }));
