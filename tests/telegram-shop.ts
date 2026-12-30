import { expect, vi } from "vitest";
import { INIT_DATA_HEADER } from "@/lib/telegram";
import { webhookSecret } from "@/server/telegram-config";
import {
  botMessage,
  FAKE_GROUP,
  FAKE_TOKEN,
  messageUpdate,
  pressUpdate,
  signInitData,
  startFakeApi,
  textUpdate,
  type Call,
  type FakeUser,
  type Reaction,
} from "../scripts/fake-telegram";
import { getTestDatabaseUrl } from "./test-db";

export const settled = (ms = 100) =>
  new Promise((resolve) => setTimeout(resolve, ms));

type Button = {
  text: string;
  callback_data?: string;
  url?: string;
  web_app?: { url: string };
};

/**
 * The bot of the real server, turned on against a local Bot API. Call it at the
 * top level of a test file, before anything reads the environment. The file
 * itself has to replace `next/server`, `next/headers` and the pictures.
 */
export async function openShop({ group = true } = {}) {
  const control = {
    react: (() => null) as (call: Call) => Reaction,
    files: new Map<string, Buffer>(),
  };
  const api = await startFakeApi({
    react: (call) => control.react(call),
    file: (id) => control.files.get(id) ?? null,
  });
  vi.stubEnv("DATABASE_URL", getTestDatabaseUrl());
  vi.stubEnv("TELEGRAM_BOT_TOKEN", FAKE_TOKEN);
  if (group) vi.stubEnv("TELEGRAM_ADMIN_CHAT_ID", String(FAKE_GROUP));
  vi.stubEnv("TELEGRAM_API_ROOT", api.root);
  vi.stubEnv("APP_URL", "https://shop.test");
  vi.stubEnv("PAYMENT_CARD_NUMBER", "8600 1234 1234 1234");
  vi.stubEnv("PAYMENT_CARD_HOLDER", "NAMUNA EGASI");
  const server = await import("@/server/telegram");
  const { POST: webhook } = await import("@/app/api/telegram/webhook/route");

  async function update(body: object) {
    const response = await webhook(
      new Request("https://shop.test/api/telegram/webhook", {
        method: "POST",
        headers: {
          "x-telegram-bot-api-secret-token": webhookSecret({
            token: FAKE_TOKEN,
          }),
        },
        body: JSON.stringify(body),
      }),
    );
    expect(response.status).toBe(200);
  }

  const sentTo = (chat: number) =>
    api.sent().filter(({ chat_id }) => chat_id === chat);

  return {
    api,
    control,
    server,
    update,
    sentTo,
    /** The last message to a chat, once there are as many as expected. */
    async lastTo(chat: number, count: number) {
      await vi.waitFor(() => expect(sentTo(chat)).toHaveLength(count), 3000);
      const message = sentTo(chat).at(-1);
      if (!message) throw new Error("Nothing was sent");
      return message;
    },
    say: (from: FakeUser, text: string, inGroup?: number, content?: object) =>
      update(textUpdate(from, text, inGroup, content)),
    send: (from: FakeUser, content: object) =>
      update(messageUpdate(from, undefined, content)),
    /** Presses a button under a message; returns the answer shown to them. */
    async press(
      from: FakeUser,
      data: string,
      message: { chat_id: unknown; message_id: number },
      content?: object,
    ) {
      const pressed = pressUpdate(
        from,
        data,
        botMessage(Number(message.chat_id), message.message_id, content),
      );
      await update(pressed);
      const answers = () =>
        api.calls.filter(
          ({ method, payload }) =>
            method === "answerCallbackQuery" &&
            payload.callback_query_id === pressed.callback_query.id,
        );
      await vi.waitFor(() => expect(answers()).toHaveLength(1), 3000);
      return answers()[0]?.payload as { text?: string; show_alert?: boolean };
    },
    /** What was done to a message after it had been sent. */
    editsOf: (message: { chat_id: unknown; message_id: number }) =>
      api.calls.filter(
        ({ method, payload }) =>
          method.startsWith("editMessage") &&
          payload.chat_id === message.chat_id &&
          payload.message_id === message.message_id,
      ),
    /** Every test starts like a server that has just come up. */
    reset() {
      control.react = () => null;
      control.files.clear();
      api.calls.length = 0;
      const all = globalThis as Record<string, unknown>;
      delete all.__padarkaTelegram;
      delete all.__padarkaPictures;
    },
  };
}

export const buttonsOf = (message: { reply_markup?: unknown }): Button[] =>
  (
    message.reply_markup as { inline_keyboard?: Button[][] } | undefined
  )?.inline_keyboard?.flat() ?? [];

export const signedBy = (user: FakeUser, minutesOld = 0) => ({
  [INIT_DATA_HEADER]: signInitData(FAKE_TOKEN, user, {
    signedAt: new Date(Date.now() - minutesOld * 60_000),
  }),
});
