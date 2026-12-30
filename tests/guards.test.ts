import { afterEach, describe, expect, it, vi } from "vitest";
import { parseEnv } from "@/env";
import { formatPrice } from "@/lib/format";
import { getTestDatabaseUrl } from "./test-db";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("test database guard", () => {
  it.each([
    "postgresql://u:p@127.0.0.1:5433/padarka_dev",
    "postgresql://u:p@127.0.0.1:5433/padarka_test_copy",
    "postgresql://u:p@127.0.0.1:5433",
    "",
  ])("refuses %j", (url) => {
    vi.stubEnv("TEST_DATABASE_URL", url);
    expect(() => getTestDatabaseUrl()).toThrow();
  });
});

describe("parseEnv", () => {
  it("names the bad variable without showing its value", () => {
    const parse = () => parseEnv({ DATABASE_URL: "mysql://u:secret@host/db" });
    expect(parse).toThrow("DATABASE_URL");
    expect(parse).not.toThrow("secret");
  });

  const DATABASE_URL = "postgresql://u:p@127.0.0.1:5433/padarka_dev";
  const TOKEN = `123456789:${"Aa0_-".repeat(7)}`;

  it("needs nothing about Telegram, and takes blank for missing", () => {
    for (const value of [undefined, "", "  "]) {
      expect(
        parseEnv({
          DATABASE_URL,
          TELEGRAM_BOT_TOKEN: value,
          TELEGRAM_ADMIN_CHAT_ID: value,
          APP_URL: value,
          TELEGRAM_API_ROOT: value,
        }).TELEGRAM_BOT_TOKEN,
      ).toBeUndefined();
    }
  });

  it("reads the Telegram settings", () => {
    expect(
      parseEnv({
        DATABASE_URL,
        TELEGRAM_BOT_TOKEN: ` ${TOKEN} `,
        TELEGRAM_ADMIN_CHAT_ID: "-1001234567890",
        APP_URL: "https://shop.test/",
      }),
    ).toMatchObject({
      TELEGRAM_BOT_TOKEN: TOKEN,
      TELEGRAM_ADMIN_CHAT_ID: -1001234567890,
      APP_URL: "https://shop.test",
    });
  });

  it.each([
    ["TELEGRAM_BOT_TOKEN", "123456789:short"],
    ["TELEGRAM_BOT_TOKEN", `bot${TOKEN}`],
    ["TELEGRAM_ADMIN_CHAT_ID", "@guruh_nomi"],
    ["TELEGRAM_ADMIN_CHAT_ID", "007"],
    ["APP_URL", "shop.example"],
    ["APP_URL", "http://shop.example"],
    ["APP_URL", "https://shop.example/katalog"],
    ["APP_URL", "https://user:pass@shop.example"],
    ["PAYMENT_CARD_NUMBER", "8600 1234 1234 123"],
    ["PAYMENT_CARD_NUMBER", "8600-1234-1234-1234"],
    ["PAYMENT_CARD_HOLDER", "A".repeat(61)],
    ["TELEGRAM_API_ROOT", "http://evil.example"],
    ["TELEGRAM_API_ROOT", "https://localhost.evil.example"],
  ])("refuses %s=%s without showing the value", (name, value) => {
    const parse = () => parseEnv({ DATABASE_URL, [name]: value });
    expect(parse).toThrow(name);
    expect(parse).not.toThrow(value);
  });

  it("reads the card with or without spaces, and needs none", () => {
    for (const number of ["8600 1234 1234 1234", " 8600123412341234 "]) {
      expect(
        parseEnv({
          DATABASE_URL,
          PAYMENT_CARD_NUMBER: number,
          PAYMENT_CARD_HOLDER: " ALI VALIYEV ",
        }),
      ).toMatchObject({
        PAYMENT_CARD_NUMBER: "8600123412341234",
        PAYMENT_CARD_HOLDER: "ALI VALIYEV",
      });
    }
    const without = parseEnv({ DATABASE_URL, PAYMENT_CARD_NUMBER: " " });
    expect(without.PAYMENT_CARD_NUMBER).toBeUndefined();
  });

  it("allows http only next to the local stand-in for Telegram", () => {
    const local = { DATABASE_URL, APP_URL: "http://localhost:3100" };
    expect(() => parseEnv(local)).toThrow("APP_URL");
    expect(
      parseEnv({ ...local, TELEGRAM_API_ROOT: "http://127.0.0.1:3190/" }),
    ).toMatchObject({ TELEGRAM_API_ROOT: "http://127.0.0.1:3190" });
  });
});

describe("frames around the admin panel", () => {
  const policies = async () => {
    vi.resetModules();
    const { default: config } = await import("../next.config");
    const rules = (await config.headers?.()) ?? [];
    return rules.map(({ source, headers }) => [source, headers]);
  };
  const only = (frames: string) => [
    { key: "Content-Security-Policy", value: `frame-ancestors ${frames}` },
  ];

  it("are only our own and those of Telegram Web", async () => {
    vi.stubEnv("TELEGRAM_API_ROOT", "");
    const expected = only("'self' https://*.telegram.org");
    expect(await policies()).toEqual([
      ["/admin/:path*", expected],
      ["/api/admin/:path((?!receipts/).*)", expected],
    ]);
  });

  it("can be the local stand-in, but nothing else from the environment", async () => {
    vi.stubEnv("TELEGRAM_API_ROOT", "http://127.0.0.1:3190");
    const [[, headers] = []] = await policies();
    expect(headers).toEqual(
      only(
        "'self' https://*.telegram.org http://localhost:3190 http://127.0.0.1:3190",
      ),
    );
    vi.stubEnv("TELEGRAM_API_ROOT", "http://evil.example:80");
    const [[, others] = []] = await policies();
    expect(others).toEqual(only("'self' https://*.telegram.org"));
  });
});

describe("formatPrice", () => {
  it("groups thousands", () => {
    expect(formatPrice(1_250_000).replace(/\s/g, " ")).toBe("1 250 000 so‘m");
  });
});
