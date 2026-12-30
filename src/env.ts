import { z } from "zod";

/** Missing and blank mean the same, so `NAME=` in `.env` leaves a part off. */
const optional = <T extends z.ZodType<unknown, string>>(schema: T) =>
  z
    .string()
    .optional()
    .transform((value) => value?.trim() || undefined)
    .pipe(schema.optional());

const LOOPBACK = /^(localhost|127\.0\.0\.1|\[::1\])$/;

const envFields = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  /** Uploaded photos. A relative path starts at the project root. */
  UPLOAD_DIR: z
    .string()
    .optional()
    .transform((value) => value?.trim() || "uploads"),
  /** Without it every Telegram part is off. */
  TELEGRAM_BOT_TOKEN: optional(
    z.string().regex(/^\d{5,20}:[\w-]{30,100}$/, "Not a token from @BotFather"),
  ),
  /** The group that new orders are announced in. Groups have negative ids. */
  TELEGRAM_ADMIN_CHAT_ID: optional(
    z
      .string()
      .regex(/^-?[1-9]\d{0,15}$/, "Not a chat id, for example -1001234567890")
      .transform(Number),
  ),
  /** Where customers open the site, for example `https://padarka.uz`. */
  APP_URL: optional(
    z
      .url({ protocol: /^https?$/ })
      .refine(
        (value) =>
          URL.canParse(value) &&
          value.replace(/\/$/, "") === new URL(value).origin,
        { error: "Only the origin, for example https://padarka.uz", abort: true },
      )
      .transform((value) => new URL(value).origin),
  ),
  /**
   * Only for `scripts/fake-telegram.ts` and the tests. Any other host would
   * be given the bot token, so nothing but this computer is accepted.
   */
  TELEGRAM_API_ROOT: optional(
    z
      .url({ protocol: /^http$/, hostname: LOOPBACK })
      .transform((value) => new URL(value).origin),
  ),
  /**
   * The shop's card that customers pay to. Without it the shop arranges the
   * payment by phone. Only the form is checked; whose it is, nobody can tell.
   */
  PAYMENT_CARD_NUMBER: optional(
    z
      .string()
      .transform((value) => value.replace(/\s/g, ""))
      .pipe(z.string().regex(/^\d{16}$/, "Must have 16 digits")),
  ),
  PAYMENT_CARD_HOLDER: optional(z.string().max(60)),
});

const envSchema = envFields.refine(
  // Telegram opens nothing but https; the fake one runs next to `next dev`.
  ({ APP_URL, TELEGRAM_API_ROOT }) =>
    !APP_URL?.startsWith("http:") || TELEGRAM_API_ROOT !== undefined,
  { path: ["APP_URL"], error: "Must start with https://" },
);

export type Env = z.infer<typeof envSchema>;

export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    // prettifyError names the variable and the problem, never its value.
    throw new Error(
      `Invalid environment variables:\n${z.prettifyError(result.error)}`,
    );
  }
  return result.data;
}

let cached: Env | undefined;

/**
 * Read lazily, so `next build` works without a database URL. A running server
 * still fails at startup when a value is missing: see `instrumentation.ts`.
 */
export function getEnv(): Env {
  cached ??= parseEnv(process.env);
  return cached;
}
