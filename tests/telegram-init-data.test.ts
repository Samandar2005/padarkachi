import { describe, expect, it } from "vitest";
import { parseLaunch, readInitData } from "@/components/telegram/launch";
import { verifyInitData } from "@/server/telegram-init-data";
import { FAKE_TOKEN, signInitData } from "../scripts/fake-telegram";

const USER = { id: 777, first_name: "Aziza & <b>", username: "aziza" };
const NOW = new Date("2026-06-15T05:00:00Z");
const hoursAgo = (hours: number) => new Date(NOW.getTime() - hours * 3_600_000);

const verify = (initData: string, token = FAKE_TOKEN) =>
  verifyInitData(initData, { token }, NOW);
const sign = (options: Parameters<typeof signInitData>[2] = {}) =>
  signInitData(FAKE_TOKEN, USER, { signedAt: NOW, ...options });
const REFUSED = { ok: false, error: { code: "telegram_login_failed" } };

/** The same data with one field changed after signing. */
function change(initData: string, name: string, value: string | null) {
  const fields = new URLSearchParams(initData);
  if (value === null) fields.delete(name);
  else fields.set(name, value);
  return fields.toString();
}

describe("verifyInitData", () => {
  it("returns the customer of genuine data", () => {
    expect(verify(sign())).toEqual({ ok: true, value: USER });
    // Fields that Telegram adds later are signed as well.
    expect(verify(sign({ extra: { signature: "x_-", chat_type: "private" } })))
      .toMatchObject({ ok: true });
  });

  it("matches a value computed independently of our own signer", async () => {
    // The formula of the documentation, with WebCrypto.
    const bytes = (text: string) => new TextEncoder().encode(text);
    const hmac = async (key: BufferSource, text: string) =>
      crypto.subtle.sign(
        "HMAC",
        await crypto.subtle.importKey(
          "raw",
          key,
          { name: "HMAC", hash: "SHA-256" },
          false,
          ["sign"],
        ),
        bytes(text),
      );
    const user = JSON.stringify(USER);
    const date = NOW.getTime() / 1000;
    const secret = await hmac(bytes("WebAppData"), FAKE_TOKEN);
    const hash = Buffer.from(
      await hmac(secret, `auth_date=${date}\nquery_id=Q\nuser=${user}`),
    ).toString("hex");
    const data = `query_id=Q&user=${encodeURIComponent(user)}&auth_date=${date}&hash=${hash}`;
    expect(verify(data)).toMatchObject({ ok: true });
  });

  it.each([
    ["the user", change(sign(), "user", JSON.stringify({ ...USER, id: 1 }))],
    ["the date", change(sign(), "auth_date", String(NOW.getTime() / 1000 + 1))],
    ["a removed field", change(sign(), "query_id", null)],
    ["an added field", `${sign()}&start_param=x`],
    ["no hash", change(sign(), "hash", null)],
    ["an empty hash", change(sign(), "hash", "")],
    ["a short hash", change(sign(), "hash", "ab")],
    ["a hash that is no hex", change(sign(), "hash", "z".repeat(64))],
    ["a second user", `${sign()}&user=%7B%22id%22%3A1%7D`],
    ["a second hash", `${sign()}&hash=${"0".repeat(64)}`],
    ["nothing", ""],
    ["nonsense", "%E0%A4%A"],
    ["too much", `${sign()}&x=${"x".repeat(9000)}`],
  ])("refuses data with %s", (_name, initData) => {
    expect(verify(initData)).toEqual(REFUSED);
  });

  it("refuses data signed for another bot", () => {
    expect(verify(sign(), `2${FAKE_TOKEN}`)).toEqual(REFUSED);
  });

  it("accepts 24 hours, and a clock that runs a little ahead", () => {
    expect(verify(sign({ signedAt: hoursAgo(24) }))).toMatchObject({ ok: true });
    expect(verify(sign({ signedAt: hoursAgo(24.01) }))).toEqual(REFUSED);
    expect(verify(sign({ signedAt: hoursAgo(-0.05) }))).toMatchObject({
      ok: true,
    });
    expect(verify(sign({ signedAt: hoursAgo(-1) }))).toEqual(REFUSED);
  });

  it.each(["", "x", "{}", "null", '{"id":-5,"first_name":"A"}'])(
    "refuses the signed but unusable user %j",
    (user) => {
      expect(verify(sign({ extra: { user } }))).toEqual(REFUSED);
    },
  );
});

describe("launch data in the browser", () => {
  const hash = (initData: string) =>
    `#tgWebAppData=${encodeURIComponent(initData)}&tgWebAppVersion=8.0`;

  it("passes the signed data on so that the server accepts it", () => {
    const launch = parseLaunch(hash(sign()));
    expect(launch).toMatchObject({ userId: 777, canWrite: false });
    expect(verify(launch?.initData ?? "")).toMatchObject({ ok: true });
  });

  it("turns raw letters into something a header can carry", () => {
    const signed = signInitData(
      FAKE_TOKEN,
      { id: 5, first_name: "Азиза 🌸" },
      { signedAt: NOW },
    );
    const raw = signed.replace(/user=[^&]*/, (field) =>
      decodeURIComponent(field.replaceAll("+", " ")),
    );
    const launch = readInitData(raw);
    expect(launch?.initData).toMatch(/^[\x20-\x7e]+$/);
    expect(verify(launch?.initData ?? "")).toMatchObject({
      ok: true,
      value: { first_name: "Азиза 🌸" },
    });
  });

  it("takes the data Telegram added, not what the link came with", () => {
    const mine = signInitData(FAKE_TOKEN, { ...USER, id: 1 });
    expect(parseLaunch(`${hash(mine)}&${hash(sign()).slice(1)}`)?.userId).toBe(777);
  });

  it.each(["", "#toplam", "#tgWebAppData=", "#tgWebAppData=query_id%3D1"])(
    "finds nobody in %j",
    (address) => {
      expect(parseLaunch(address)).toBeNull();
    },
  );
});
