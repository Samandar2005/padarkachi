import { createHash, timingSafeEqual } from "node:crypto";
import { BotError, type Api } from "grammy";
import { getDb } from "@/db/client";
import { INIT_DATA_HEADER } from "@/lib/telegram";
import { messages } from "@/messages";
import { fail, ok, type Result } from "./result";
import {
  logTelegramError,
  readFailure,
  telegramApi,
  type TelegramFailure,
} from "./telegram-api";
import { createBot, messageOptions } from "./telegram-bot";
import { getTelegram, webhookSecret, type Telegram } from "./telegram-config";
import {
  verifyInitData,
  type TelegramLoginError,
  type TelegramUser,
} from "./telegram-init-data";
import {
  countFailures,
  sendDueMessages,
  type FailureCount,
  type Sender,
} from "./telegram-outbox";

// What the running server knows and does about Telegram. The rest of the
// business logic only queues messages and never waits for Telegram.

const SECOND = 1000;
const SWEEP = 20 * SECOND;
const FIRST_RETRY = 5 * SECOND;
const LAST_RETRY = 10 * 60 * SECOND;
/** Telegram repeats an update only while it is among the latest ones. */
const UPDATES_REMEMBERED = 1000;

type BotInfo = Awaited<ReturnType<Api["getMe"]>>;

type State = {
  started: boolean;
  botInfo: BotInfo | undefined;
  /** Why the last attempt to set the bot up failed. */
  setupFailure: TelegramFailure | null;
  movedGroup: number | null;
  sending: boolean;
  /** Something was queued while the sender was already at work. */
  again: boolean;
  pausedUntil: number;
  updates: Set<number>;
};

// `instrumentation.ts` and the routes are bundled apart, each with its own copy
// of this module, and hot reload adds more. The state has to be one.
const globalForTelegram = globalThis as typeof globalThis & {
  __padarkaTelegram?: State;
};

function getState(): State {
  globalForTelegram.__padarkaTelegram ??= {
    started: false,
    botInfo: undefined,
    setupFailure: null,
    movedGroup: null,
    sending: false,
    again: false,
    pausedUntil: 0,
    updates: new Set(),
  };
  return globalForTelegram.__padarkaTelegram;
}

/* Starting */

/** Called once when the server starts. Returns at once and never throws. */
export function startTelegram(): void {
  const telegram = getTelegram();
  const state = getState();
  if (!telegram || state.started) return;
  state.started = true;
  void setUp(telegram, FIRST_RETRY);
  // Finds what a restart or an outage has left behind.
  setInterval(wakeSender, SWEEP).unref();
  wakeSender();
}

async function setUp(telegram: Telegram, retryIn: number): Promise<void> {
  const state = getState();
  const { appUrl } = telegram;
  const api = telegramApi(telegram);
  try {
    state.botInfo = await api.getMe();
    // Without an address this is a developer's computer, and the bot belongs
    // to the real server.
    if (appUrl) {
      await api.setWebhook(`${appUrl}/api/telegram/webhook`, {
        secret_token: webhookSecret(telegram),
        allowed_updates: ["message"],
      });
      await api.setChatMenuButton({
        menu_button: {
          type: "web_app",
          text: messages.telegram.bot.menuButton,
          web_app: { url: `${appUrl}/` },
        },
      });
      await api.setMyCommands(
        [{ command: "start", description: messages.telegram.bot.startCommand }],
        { scope: { type: "all_private_chats" } },
      );
    }
    state.setupFailure = null;
  } catch (error) {
    logTelegramError("bot setup", error);
    state.setupFailure = readFailure(error).failure;
    setTimeout(
      () => void setUp(telegram, Math.min(retryIn * 2, LAST_RETRY)),
      retryIn,
    ).unref();
  }
}

/* Sending */

/**
 * Starts sending what is queued, in the background. Call it after the
 * transaction: neither an order nor an admin waits for Telegram.
 */
export function wakeSender(): void {
  const telegram = getTelegram();
  if (!telegram) return;
  const state = getState();
  state.again = true;
  if (!state.sending) void sendQueued(telegram, state);
}

async function sendQueued(telegram: Telegram, state: State): Promise<void> {
  state.sending = true;
  try {
    const api = telegramApi(telegram);
    const sender: Sender = {
      telegram,
      movedGroup: state.movedGroup,
      send: (chatId, { html, button }) =>
        api.sendMessage(chatId, html, messageOptions(button)),
    };
    while (state.again && Date.now() >= state.pausedUntil) {
      state.again = false;
      const { pausedUntil } = await sendDueMessages(getDb(), sender);
      state.movedGroup = sender.movedGroup;
      state.pausedUntil = pausedUntil ?? 0;
    }
  } catch (error) {
    // The database is away. The rows stay, and the next sweep tries again.
    logTelegramError("sending", error);
  } finally {
    state.sending = false;
  }
}

/* The webhook */

export function isFromTelegram(request: Request, telegram: Telegram): boolean {
  const given = request.headers.get("x-telegram-bot-api-secret-token") ?? "";
  // Hashed first, because the comparison needs equal lengths.
  const hash = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(hash(given), hash(webhookSecret(telegram)));
}

/** Handles one update. Never throws: Telegram has been answered already. */
export async function handleUpdate(
  telegram: Telegram,
  update: unknown,
): Promise<void> {
  const id = (update as { update_id?: unknown } | null)?.update_id;
  if (typeof id !== "number") return;
  const state = getState();
  if (state.updates.has(id)) return;
  state.updates.add(id);
  for (const oldest of state.updates) {
    if (state.updates.size <= UPDATES_REMEMBERED) break;
    state.updates.delete(oldest);
  }

  try {
    // The setup may not have come this far yet.
    state.botInfo ??= await telegramApi(telegram).getMe();
    const bot = createBot(telegram, getDb(), {
      botInfo: state.botInfo,
      wakeSender,
    });
    await bot.handleUpdate(update as Parameters<typeof bot.handleUpdate>[0]);
  } catch (error) {
    // grammY wraps what a handler threw.
    logTelegramError("update", error instanceof BotError ? error.error : error);
  }
}

/* Requests from the Mini App */

/**
 * The Telegram customer who sent the request, or null for an ordinary visitor.
 * Data that is there but not valid is an error, never a visitor: the same order
 * sent once as a customer and once as a guest would become two orders.
 */
export function readTelegramUser(
  request: Request,
): Result<TelegramUser | null, TelegramLoginError> {
  const initData = request.headers.get(INIT_DATA_HEADER);
  if (initData === null) return ok(null);
  const telegram = getTelegram();
  return telegram
    ? verifyInitData(initData, telegram)
    : fail({ code: "telegram_login_failed" });
}

/* What the pages show */

/** "https://t.me/name", or null while the bot cannot answer there. */
export function botLink(): string | null {
  const { botInfo } = getState();
  return getTelegram()?.appUrl && botInfo
    ? `https://t.me/${botInfo.username}`
    : null;
}

export type TelegramStatus = {
  username: string | null;
  hasAppUrl: boolean;
  setupFailure: TelegramFailure | null;
  group:
    | { state: "off" | "on" | "missing" | "unknown" }
    | { state: "moved"; id: number };
  failures: FailureCount[];
};

/** For the admin panel. Null while the bot is off. */
export async function getTelegramStatus(): Promise<TelegramStatus | null> {
  const telegram = getTelegram();
  if (!telegram) return null;
  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * SECOND);
  const [group, failures] = await Promise.all([
    findGroup(telegram),
    countFailures(getDb(), weekAgo),
  ]);
  // Read last: the setup may have ended meanwhile.
  const { botInfo, setupFailure } = getState();
  return {
    username: botInfo?.username ?? null,
    hasAppUrl: telegram.appUrl !== null,
    setupFailure,
    group,
    failures,
  };
}

/** Asks Telegram each time: the owner looks here right after adding the bot. */
async function findGroup(telegram: Telegram): Promise<TelegramStatus["group"]> {
  const { adminChatId, token } = telegram;
  if (adminChatId === null) return { state: "off" };
  const botId = Number(token.split(":")[0]);
  try {
    const member = await telegramApi(telegram).getChatMember(adminChatId, botId);
    const canWrite =
      member.status === "restricted"
        ? member.is_member && member.can_send_messages
        : member.status !== "left" && member.status !== "kicked";
    return { state: canWrite ? "on" : "missing" };
  } catch (error) {
    const { failure, movedTo } = readFailure(error);
    if (movedTo !== undefined) return { state: "moved", id: movedTo };
    return {
      state:
        failure === "blocked" ||
        failure === "chat_not_found" ||
        failure === "rejected"
          ? "missing"
          : "unknown",
    };
  }
}
