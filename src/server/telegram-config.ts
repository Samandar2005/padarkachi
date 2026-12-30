import { createHmac } from "node:crypto";
import { getEnv } from "@/env";
import { getPaymentCard, type PaymentCard } from "./payment-card";

export type Telegram = {
  token: string;
  /** The group for orders and receipts, if the owner has set one. */
  adminChatId: number | null;
  /**
   * The public origin. Without it, as on a developer's computer, messages have
   * no buttons and the webhook of the real server is left alone.
   */
  appUrl: string | null;
  /** Only when a local stand-in replaces Telegram. */
  apiRoot: string | undefined;
  /** What the bot tells customers to pay to. */
  card: PaymentCard | null;
};

/** Null while there is no bot token: everything about Telegram is then off. */
export function getTelegram(): Telegram | null {
  const env = getEnv();
  if (!env.TELEGRAM_BOT_TOKEN) return null;
  return {
    token: env.TELEGRAM_BOT_TOKEN,
    adminChatId: env.TELEGRAM_ADMIN_CHAT_ID ?? null,
    appUrl: env.APP_URL ?? null,
    apiRoot: env.TELEGRAM_API_ROOT,
    card: getPaymentCard(),
  };
}

/** Derived, so that the owner has one secret less to set. */
export function webhookSecret({ token }: Pick<Telegram, "token">): string {
  return createHmac("sha256", token).update("padarka-webhook").digest("hex");
}
