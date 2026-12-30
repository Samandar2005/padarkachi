import { createHash } from "node:crypto";
import { InputFile, type Api } from "grammy";
import type { Db } from "@/db/client";
import { storeSettings } from "@/db/schema";
import { messages } from "@/messages";
import { listAdminChats } from "./admin-telegram";
import {
  logTelegramError,
  readFailure,
  type TelegramFailure,
} from "./telegram-api";
import { webhookSecret, type Telegram } from "./telegram-config";
import { readPicture } from "./telegram-pictures";

const text = messages.telegram.bot;

/** The panel as a Mini App; it signs the admin in by the Telegram account. */
export const panelUrl = (appUrl: string) => `${appUrl}/admin/telegram`;

type Step = {
  name: string;
  chatId?: number;
  /** Without it the bot does not do its work; the others are for the looks. */
  needed: boolean;
  run: () => Promise<unknown>;
};

/** The buttons and commands that a connected admin sees instead of the shop. */
const adminMenu = (api: Api, appUrl: string, chatId: number): Step[] => [
  {
    name: "menu button of a chat",
    chatId,
    needed: true,
    run: () =>
      api.setChatMenuButton({
        chat_id: chatId,
        menu_button: {
          type: "web_app",
          text: text.adminMenuButton,
          web_app: { url: panelUrl(appUrl) },
        },
      }),
  },
  {
    name: "commands of a chat",
    chatId,
    needed: true,
    run: () =>
      api.setMyCommands(
        [
          { command: "start", description: text.commands.adminStart },
          { command: "tolovlar", description: text.commands.payments },
        ],
        { scope: { type: "chat", chat_id: chatId } },
      ),
  },
];

/** Back to what everybody has. */
const customerMenu = (api: Api, chatId: number): Step[] => [
  {
    name: "menu button of a chat",
    chatId,
    needed: true,
    run: () =>
      api.setChatMenuButton({
        chat_id: chatId,
        menu_button: { type: "default" },
      }),
  },
  {
    name: "commands of a chat",
    chatId,
    needed: true,
    run: () =>
      api.deleteMyCommands({ scope: { type: "chat", chat_id: chatId } }),
  },
];

/** Never throws: a menu that stays as it was does no harm. */
export async function showMenu(
  api: Api,
  { appUrl }: Telegram,
  chatId: number,
  { admin }: { admin: boolean },
): Promise<void> {
  if (!appUrl) return;
  await runSteps(
    admin ? adminMenu(api, appUrl, chatId) : customerMenu(api, chatId),
    new Set(),
  );
}

export type SetupResult = {
  /** The first failure of something that is needed. */
  failure: TelegramFailure | null;
  /** Some steps are worth another try. */
  retry: boolean;
  retryAfterSeconds: number;
};

/** Does every step that is not in `done` yet, whatever happens to the others. */
async function runSteps(
  steps: Step[],
  done: Set<string>,
): Promise<SetupResult> {
  const result: SetupResult = {
    failure: null,
    retry: false,
    retryAfterSeconds: 0,
  };
  for (const { name, chatId = "", needed, run } of steps) {
    const key = `${name} ${chatId}`;
    if (done.has(key)) continue;
    try {
      await run();
      done.add(key);
    } catch (error) {
      logTelegramError(`setup, ${name}`, error);
      const { failure, retryAfterSeconds = 0 } = readFailure(error);
      if (needed) result.failure ??= failure;
      // Telegram will not like a picture better the next time.
      else if (failure === "rejected") continue;
      result.retry = true;
      result.retryAfterSeconds = Math.max(
        result.retryAfterSeconds,
        retryAfterSeconds,
      );
    }
  }
  return result;
}

/** Everything the bot of the real server needs to be told. */
export async function setUpBot(
  api: Api,
  telegram: Telegram & { appUrl: string },
  db: Db,
  done: Set<string>,
): Promise<SetupResult> {
  const { appUrl } = telegram;
  const steps: Step[] = [
    {
      name: "webhook",
      needed: true,
      run: () =>
        api.setWebhook(`${appUrl}/api/telegram/webhook`, {
          secret_token: webhookSecret(telegram),
          allowed_updates: ["message", "callback_query"],
        }),
    },
    {
      name: "menu button",
      needed: true,
      run: () =>
        api.setChatMenuButton({
          menu_button: {
            type: "web_app",
            text: text.menuButton,
            web_app: { url: `${appUrl}/` },
          },
        }),
    },
    {
      name: "commands",
      needed: true,
      run: () =>
        api.setMyCommands(
          [{ command: "start", description: text.commands.start }],
          { scope: { type: "all_private_chats" } },
        ),
    },
    {
      name: "description",
      needed: false,
      run: () => api.setMyDescription(text.description),
    },
    {
      name: "short description",
      needed: false,
      run: () => api.setMyShortDescription(text.shortDescription),
    },
    {
      name: "profile photo",
      needed: false,
      run: () => setProfilePhoto(api, telegram, db),
    },
  ];
  try {
    for (const chatId of await listAdminChats(db)) {
      // Only for the looks here: one admin who left Telegram is no trouble.
      steps.push(
        ...adminMenu(api, appUrl, chatId).map((step) => ({
          ...step,
          needed: false,
        })),
      );
    }
  } catch (error) {
    logTelegramError("setup, admins", error);
  }
  return runSteps(steps, done);
}

/** Telegram keeps every photo it is given, so each one is sent only once. */
async function setProfilePhoto(api: Api, { token }: Telegram, db: Db) {
  const data = await readPicture("logo");
  if (!data) return;
  const hash = createHash("sha256").update(data).digest("hex");
  const botPhoto = `${token.split(":")[0]}:${hash}`;
  const [shop] = await db
    .select({ botPhoto: storeSettings.botPhoto })
    .from(storeSettings);
  if (shop?.botPhoto === botPhoto) return;
  await api.setMyProfilePhoto({
    type: "static",
    photo: new InputFile(data, "logo.jpg"),
  });
  await db.update(storeSettings).set({ botPhoto });
}
