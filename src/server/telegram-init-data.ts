import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { fail, ok, type Result } from "./result";
import type { Telegram } from "./telegram-config";

const MAX_AGE = 24 * 60 * 60;
/** Opens the admin panel, so a copy of the data must not be of use for long. */
export const MAX_ADMIN_AGE = 60 * 60;
/** The clocks of Telegram and of this server may differ a little. */
const MAX_AHEAD = 5 * 60;
const MAX_LENGTH = 8 * 1024;

/** A Telegram account, in the shape that both the Mini App and the bot get. */
const telegramUser = z.object({
  id: z.int().positive(),
  first_name: z.string(),
  last_name: z.string().optional(),
  username: z.string().optional(),
});

export type TelegramUser = z.infer<typeof telegramUser>;

export type TelegramLoginError = { code: "telegram_login_failed" };

/**
 * The customer behind a Mini App request. Their app gets the data from Telegram,
 * signed with the bot token, and passes it on unchanged:
 * https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 */
export function verifyInitData(
  initData: string,
  { token }: Pick<Telegram, "token">,
  now = new Date(),
  maxAge = MAX_AGE,
): Result<TelegramUser, TelegramLoginError> {
  const refused = fail({ code: "telegram_login_failed" });
  if (initData.length > MAX_LENGTH) return refused;

  const fields = [...new URLSearchParams(initData)];
  const values = new Map(fields);
  // With a repeated field, two readers could see two different users.
  if (values.size !== fields.length) return refused;

  const hash = values.get("hash") ?? "";
  if (!/^[0-9a-f]{64}$/.test(hash)) return refused;
  values.delete("hash");
  const checked = [...values]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([name, value]) => `${name}=${value}`)
    .join("\n");
  const key = createHmac("sha256", "WebAppData").update(token).digest();
  const expected = createHmac("sha256", key).update(checked).digest();
  if (!timingSafeEqual(expected, Buffer.from(hash, "hex"))) return refused;

  const signedAt = Number(values.get("auth_date"));
  const age = now.getTime() / 1000 - signedAt;
  // Written so that NaN is refused as well.
  if (!(age <= maxAge && age >= -MAX_AHEAD)) return refused;

  try {
    const user = telegramUser.safeParse(JSON.parse(values.get("user") ?? ""));
    return user.success ? ok(user.data) : refused;
  } catch {
    return refused;
  }
}
