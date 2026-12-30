import { Api, GrammyError, HttpError } from "grammy";
import type { Telegram } from "./telegram-config";

/** Shorter than the lease of a message, see `telegram-outbox.ts`. */
const TIMEOUT_SECONDS = 10;

export const clientOptions = ({ apiRoot }: Telegram) => ({
  timeoutSeconds: TIMEOUT_SECONDS,
  ...(apiRoot && { apiRoot }),
});

export const telegramApi = (telegram: Telegram) =>
  new Api(telegram.token, clientOptions(telegram));

/** Why a call did not work, in the words of the admin panel. */
export type TelegramFailure =
  /** The customer blocked the bot or never started it; the group removed it. */
  | "blocked"
  | "chat_not_found"
  /** Refused for a reason that trying again does not change. */
  | "rejected"
  | "bad_token"
  | "rate_limited"
  /** No answer, or Telegram has trouble itself. */
  | "unreachable";

export type FailedCall = {
  failure: TelegramFailure;
  retryAfterSeconds?: number;
  /** The new id of a group that has become a supergroup. */
  movedTo?: number;
};

export function readFailure(error: unknown): FailedCall {
  // Anything that is not an answer of Telegram: no network, a timeout, HTML.
  if (!(error instanceof GrammyError)) return { failure: "unreachable" };
  const { error_code: code, description, parameters } = error;
  if (code === 429) {
    return {
      failure: "rate_limited",
      retryAfterSeconds: parameters.retry_after ?? 30,
    };
  }
  if (parameters.migrate_to_chat_id !== undefined) {
    return {
      failure: "chat_not_found",
      movedTo: parameters.migrate_to_chat_id,
    };
  }
  // Telegram answers 404 to a token of the wrong shape, 401 to a revoked one.
  if (code === 401 || code === 404) return { failure: "bad_token" };
  if (code === 403) return { failure: "blocked" };
  if (code >= 500) return { failure: "unreachable" };
  return {
    failure: /chat not found/i.test(description)
      ? "chat_not_found"
      : "rejected",
  };
}

/**
 * The only way Telegram errors reach the log. The error objects stay out of it:
 * the address of every call contains the bot token, and a payload customer data.
 */
export function logTelegramError(what: string, error: unknown): void {
  console.error(`Telegram, ${what}: ${describe(error)}`);
}

function describe(error: unknown): string {
  if (error instanceof GrammyError) {
    // A refused button is quoted with its address, the key to an order.
    const reason = error.description.replace(/\S*:\/\/\S*/g, "(url)");
    return `${error.method} answered ${error.error_code} ${reason}`;
  }
  if (error instanceof HttpError) return error.message;
  // Database errors carry query parameters in the message, others may too.
  return error instanceof Error ? error.name : "unknown error";
}
