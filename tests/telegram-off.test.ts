import { afterAll, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import * as schema from "@/db/schema";
import { INIT_DATA_HEADER } from "@/lib/telegram";
import { FAKE_TOKEN, signInitData } from "../scripts/fake-telegram";
import { addVariant, orderInput } from "./fixtures";
import { getTestDatabaseUrl, withCommits } from "./test-db";

// Without a token the site works as if there were no Telegram.

vi.mock("next/server", () => ({ connection: async () => {} }));
vi.stubEnv("DATABASE_URL", getTestDatabaseUrl());

const server = await import("@/server/telegram");
const { POST: webhook } = await import("@/app/api/telegram/webhook/route");
const { POST: order } = await import("@/app/api/orders/route");

afterAll(async () => {
  await getDb().$client.end();
  vi.unstubAllEnvs();
});

const submit = (input: unknown, headers = {}) =>
  order(
    new Request("https://shop.test/api/orders", {
      method: "POST",
      headers: {
        host: "shop.test",
        origin: "https://shop.test",
        "content-type": "application/json",
        ...headers,
      },
      body: JSON.stringify(input),
    }),
    undefined as never,
  );

describe("without a bot token", () => {
  it("nothing calls Telegram, listens to it or shows it", async () => {
    const calls = vi.spyOn(globalThis, "fetch");
    const timers = vi.spyOn(globalThis, "setInterval");
    server.startTelegram();
    server.wakeSender();
    expect(timers).not.toHaveBeenCalled();
    expect(calls).not.toHaveBeenCalled();
    timers.mockRestore();
    calls.mockRestore();
    expect(server.botLink()).toBeNull();
    expect(await server.getTelegramStatus()).toBeNull();
    const request = new Request("https://shop.test", {
      method: "POST",
      body: "{}",
    });
    expect((await webhook(request)).status).toBe(404);
  });

  it("orders work, leave no messages, and signed data proves nothing", () =>
    withCommits(async (db) => {
      const variant = await addVariant(db);
      const input = orderInput(variant.id, {
        pickupAt: new Date(Date.now() + 86_400_000).toISOString(),
      });
      const user = { id: 777, first_name: "Aziza" };
      for (const token of ["", FAKE_TOKEN]) {
        const headers = { [INIT_DATA_HEADER]: signInitData(token, user) };
        expect((await submit(input, headers)).status).toBe(401);
      }
      expect((await submit(input)).status).toBe(201);
      expect(await db.$count(schema.telegramMessages)).toBe(0);
      expect(await db.$count(schema.customers)).toBe(0);
    }));
});
