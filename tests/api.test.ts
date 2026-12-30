import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import * as schema from "@/db/schema";
import { saveAdmin } from "@/server/auth";
import { clientIp, isSameOrigin } from "@/server/http";
import { addVariant, only, orderInput, stockOf } from "./fixtures";
import { getTestDatabaseUrl, withCommits } from "./test-db";

// The real route handlers, against the test database. Only the parts of Next.js
// that need a running server are replaced.

const jar = vi.hoisted(() => ({
  cookies: new Map<string, { value: string; options: object }>(),
}));

vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => jar.cookies.get(name),
    set: (name: string, value: string, options: object) =>
      jar.cookies.set(name, { value, options }),
  }),
}));

// Before the first use of getDb(), which otherwise opens the dev database.
vi.stubEnv("DATABASE_URL", getTestDatabaseUrl());

const { POST: quote } = await import("@/app/api/cart/quote/route");
const { POST: order } = await import("@/app/api/orders/route");
const { GET: status } = await import("@/app/api/orders/[token]/route");
const { POST: login } = await import("@/app/api/admin/login/route");
const { POST: logout } = await import("@/app/api/admin/logout/route");
const { GET: me } = await import("@/app/api/admin/me/route");

beforeEach(() => jar.cookies.clear());
afterAll(async () => {
  await getDb().$client.end();
  vi.unstubAllEnvs();
});

const HEADERS = {
  host: "shop.test",
  origin: "https://shop.test",
  "content-type": "application/json",
};

let lastAddress = 0;

function post(body: unknown, headers: Record<string, string> = {}) {
  return new Request("https://shop.test/api", {
    method: "POST",
    headers: {
      ...HEADERS,
      // Its own address each time, so that limits do not add up.
      "x-forwarded-for": `198.51.100.${++lastAddress}`,
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

const context = undefined as never;
const tokenContext = (token: string) => ({ params: Promise.resolve({ token }) });

async function answer(response: Response | Promise<Response>) {
  const { status: code, headers } = await response;
  expect(headers.get("cache-control")).toBe("no-store");
  return { code, body: await (await response).json() };
}

const tomorrow = () => new Date(Date.now() + 86_400_000).toISOString();

describe("orders", () => {
  it("quotes, creates once and shows the order", () =>
    withCommits(async (db) => {
      const variant = await addVariant(db);
      const items = [{ variantId: variant.id, quantity: 1 }];
      expect(await answer(quote(post({ items }), context))).toMatchObject({
        code: 200,
        body: { total: 100_000 },
      });

      const input = orderInput(variant.id, {
        pickupAt: tomorrow(),
        source: "mini_app",
        customerId: 1,
      });
      const first = await answer(order(post(input), context));
      expect(first).toMatchObject({ code: 201, body: { total: 100_000 } });
      expect(await answer(order(post(input), context))).toEqual({
        code: 200,
        body: first.body,
      });
      expect(await stockOf(db, variant.id)).toBe(4);
      expect(only(await db.select().from(schema.orders))).toMatchObject({
        source: "web",
        customerId: null,
      });

      const { publicToken } = first.body;
      const shown = await answer(
        status(new Request("https://shop.test"), tokenContext(publicToken)),
      );
      expect(shown).toMatchObject({ code: 200, body: { status: "new" } });
      expect(JSON.stringify(shown.body)).not.toContain(input.phone);
      for (const token of ["x", crypto.randomUUID()]) {
        expect(
          await answer(
            status(new Request("https://shop.test"), tokenContext(token)),
          ),
        ).toMatchObject({
          code: 404,
          body: { error: { code: "order_not_found" } },
        });
      }
    }));

  it("explains a refusal with a code, a text and the details", () =>
    withCommits(async (db) => {
      const variant = await addVariant(db);
      const input = orderInput(variant.id, { pickupAt: tomorrow(), total: 1 });
      expect(await answer(order(post(input), context))).toEqual({
        code: 409,
        body: {
          error: {
            code: "total_changed",
            message: expect.stringContaining("Narxlar"),
            total: 100_000,
          },
        },
      });
    }));

  it("limits submits per address", () =>
    withCommits(async () => {
      const send = (forwarded: string) =>
        order(post({}, { "x-forwarded-for": forwarded }), context);
      for (let i = 0; i < 10; i++) {
        // Changing the part a client controls does not help.
        expect((await send(`10.0.0.${i}, 203.0.113.7`)).status).toBe(400);
      }
      const refused = await send("10.0.0.99, 203.0.113.7");
      expect(refused.status).toBe(429);
      expect(Number(refused.headers.get("retry-after"))).toBeGreaterThan(500);
      expect((await send("203.0.113.8")).status).toBe(400);
    }));
});

describe("admin", () => {
  it("logs in, is recognised, and logs out", () =>
    withCommits(async (db) => {
      const credentials = {
        login: "egasi",
        password: randomBytes(12).toString("base64url"),
      };
      await saveAdmin(db, { ...credentials, name: "Egasi" });
      const whoAmI = () => answer(me(new Request("https://shop.test"), context));

      expect((await whoAmI()).code).toBe(401);
      expect(await answer(login(post(credentials), context))).toEqual({
        code: 200,
        body: { login: "egasi", name: "Egasi" },
      });
      const cookie = jar.cookies.get("padarka_admin");
      expect(cookie?.options).toMatchObject({
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        secure: false,
      });
      expect(await whoAmI()).toEqual({
        code: 200,
        body: { login: "egasi", name: "Egasi" },
      });

      const stolen = cookie;
      expect((await logout(post(""), context)).status).toBe(200);
      expect(jar.cookies.get("padarka_admin")?.value).toBe("");
      if (stolen) jar.cookies.set("padarka_admin", stolen);
      expect((await whoAmI()).code).toBe(401);

      await login(post(credentials), context);
      await db
        .update(schema.admins)
        .set({ isActive: false })
        .where(eq(schema.admins.login, "egasi"));
      expect((await whoAmI()).code).toBe(401);
    }));
});

describe("request checks", () => {
  it.each([
    ["another site", { origin: "https://evil.test" }],
    ["a subdomain", { origin: "https://x.shop.test" }],
    ["another port", { origin: "https://shop.test:8443" }],
    ["an opaque origin", { origin: "null" }],
    ["no origin", { origin: "" }],
    [
      "a forged forwarded host",
      { origin: "https://evil.test", "x-forwarded-host": "evil.test" },
    ],
  ])("refuse %s on every state-changing route", async (_name, headers) => {
    for (const handler of [quote, order, login, logout]) {
      expect(await answer(handler(post({}, headers), context))).toEqual({
        code: 403,
        body: {
          error: { code: "forbidden_origin", message: expect.any(String) },
        },
      });
    }
  });

  it("compare the origin with the port and without case", () => {
    const from = (origin: string, host: string) =>
      isSameOrigin(new Request("http://x", { headers: { origin, host } }));
    expect(from("http://localhost:3000", "localhost:3000")).toBe(true);
    expect(from("https://shop.test", "Shop.test")).toBe(true);
    expect(from("http://localhost:3000", "localhost:3001")).toBe(false);
  });

  it("refuse other types, broken JSON and large bodies", async () => {
    const send = async (body: string, headers = {}) =>
      (await answer(login(post(body, headers), context))).code;
    expect(await send("{}", { "content-type": "text/plain" })).toBe(415);
    expect(await send("{")).toBe(400);
    expect(await send("")).toBe(400);
    expect(await send(JSON.stringify("x".repeat(17_000)))).toBe(413);

    // A stream has no Content-Length; reading stops at the limit.
    let sent = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent++;
        controller.enqueue(new Uint8Array(1024));
      },
    });
    const request = new Request("https://shop.test/api", {
      method: "POST",
      headers: HEADERS,
      body: endless,
      duplex: "half",
    } as RequestInit);
    expect((await answer(login(request, context))).code).toBe(413);
    expect(sent).toBeLessThan(30);
  });

  it("hide an unexpected error and keep customer data out of the log", () =>
    withCommits(async (db) => {
      const variant = await addVariant(db);
      const log = vi.spyOn(console, "error").mockImplementation(() => {});
      const query = vi
        .spyOn(Date.prototype, "toISOString")
        .mockImplementationOnce(() => {
          throw new Error("secret detail");
        });
      const input = orderInput(variant.id, {
        pickupAt: "2026-06-15T12:00:00Z",
      });
      expect(await answer(order(post(input), context))).toEqual({
        code: 500,
        body: {
          error: {
            code: "internal_error",
            message: expect.not.stringContaining("secret"),
          },
        },
      });
      expect(log).toHaveBeenCalledOnce();
      query.mockRestore();
      log.mockClear();

      // The same for an error from the database.
      await db.execute("alter table orders rename column note to note_x");
      try {
        const failing = orderInput(variant.id, { pickupAt: tomorrow() });
        const { code } = await answer(order(post(failing), context));
        expect(code).toBe(500);
        const logged = JSON.stringify(log.mock.calls);
        expect(logged).toContain("insert into");
        expect(logged).not.toContain(failing.phone);
      } finally {
        await db.execute("alter table orders rename column note_x to note");
        log.mockRestore();
      }
    }));
});

describe("clientIp", () => {
  const ip = (forwarded?: string) =>
    clientIp(
      new Request("http://x", {
        headers: forwarded === undefined ? {} : { "x-forwarded-for": forwarded },
      }),
    );

  it("takes the entry our proxy added", () => {
    expect(ip("203.0.113.7")).toBe("203.0.113.7");
    expect(ip("1.1.1.1, 203.0.113.7")).toBe("203.0.113.7");
    expect(ip("::ffff:203.0.113.7")).toBe("203.0.113.7");
  });

  it("counts an IPv6 network as one client", () => {
    expect(ip("2001:db8:1:2:3:4:5:6")).toBe("2001:db8:1:2::/64");
    expect(ip("2001:DB8:1:2::9")).toBe("2001:db8:1:2::/64");
    expect(ip("2001:db8::9")).toBe("2001:db8:0:0::/64");
    expect(ip("::1")).toBe("0:0:0:0::/64");
  });

  it("puts everything else together", () => {
    for (const value of [undefined, "", "abc", "203.0.113.7,", "fe80::1%eth0"]) {
      expect(ip(value)).toBe("unknown");
    }
  });
});
