import { GrammyError, InputFile, type Api } from "grammy";
import { messages } from "@/messages";
import { logTelegramError, readFailure, telegramApi } from "./telegram-api";
import type { Telegram } from "./telegram-config";
import type { Sender } from "./telegram-outbox";
import { readPicture, type PictureName } from "./telegram-pictures";
import {
  MAX_CAPTION,
  visibleLength,
  type Button,
  type Message,
} from "./telegram-texts";

// How every message of ours is sent, whoever sends it.

/** The message that carries the text and the buttons. */
export type SentMessage = { messageId: number; isCaption: boolean };

// The routes and `instrumentation.ts` are bundled apart, see `telegram.ts`.
const globalForPictures = globalThis as typeof globalThis & {
  /** What Telegram calls the pictures it already has. */
  __padarkaPictures?: Map<PictureName, string>;
};
const pictureIds = () => (globalForPictures.__padarkaPictures ??= new Map());

export const keyboard = (buttons: Button[][]) => ({
  inline_keyboard: buttons.map((row) =>
    row.map(({ text, ...button }) => {
      if ("webApp" in button) return { text, web_app: { url: button.webApp } };
      if ("copy" in button) return { text, copy_text: { text: button.copy } };
      if ("data" in button) return { text, callback_data: button.data };
      return { text, url: button.url };
    }),
  ),
});

const HTML = { parse_mode: "HTML" as const };

export const textOptions = (buttons: Button[][] = []) => ({
  ...HTML,
  link_preview_options: { is_disabled: true },
  ...(buttons.length > 0 && { reply_markup: keyboard(buttons) }),
});

/**
 * A text that does not fit under its picture or file follows it as a message of
 * its own. A picture that is missing or refused never holds the text back.
 */
export async function sendMessage(
  api: Api,
  chatId: number,
  message: Message,
): Promise<SentMessage> {
  const { buttons, room = 0 } = message;
  let { html } = message;
  if (message.file || message.picture) {
    const fits = visibleLength(html) + room <= MAX_CAPTION;
    const caption = fits
      ? {
          caption: html,
          ...HTML,
          ...(buttons.length > 0 && { reply_markup: keyboard(buttons) }),
        }
      : {};
    try {
      const messageId = await sendMedia(api, chatId, message, caption);
      if (fits && messageId !== null) return { messageId, isCaption: true };
    } catch (error) {
      if (readFailure(error).failure !== "rejected") throw error;
      logTelegramError("picture", error);
      if (message.file) {
        html += `\n\n⚠️ ${messages.telegram.bot.admin.fileRefused}`;
      }
    }
  }
  const sent = await api.sendMessage(chatId, html, textOptions(buttons));
  return { messageId: sent.message_id, isCaption: false };
}

/** Null when there is nothing to send. */
async function sendMedia(
  api: Api,
  chatId: number,
  { file, picture }: Message,
  caption: Parameters<Api["sendPhoto"]>[2],
): Promise<number | null> {
  if (file) {
    // Telegram sends a file on only as what it was.
    const sent = file.isDocument
      ? await api.sendDocument(chatId, file.fileId, caption)
      : await api.sendPhoto(chatId, file.fileId, caption);
    return sent.message_id;
  }
  if (!picture) return null;

  const ids = pictureIds();
  const known = ids.get(picture);
  if (known) {
    try {
      return (await api.sendPhoto(chatId, known, caption)).message_id;
    } catch (error) {
      if (readFailure(error).failure === "rejected") ids.delete(picture);
      throw error;
    }
  }
  const data = await readPicture(picture);
  if (!data) return null;
  const sent = await api.sendPhoto(
    chatId,
    new InputFile(data, `${picture}.jpg`),
    caption,
  );
  const id = sent.photo.at(-1)?.file_id;
  if (id) ids.set(picture, id);
  return sent.message_id;
}

/** Changes the text and takes the buttons off; null leaves the text. */
export async function editMessage(
  api: Api,
  chatId: number,
  { messageId, isCaption }: SentMessage,
  html: string | null,
): Promise<void> {
  try {
    if (html === null) {
      await api.editMessageReplyMarkup(chatId, messageId);
    } else if (isCaption) {
      await api.editMessageCaption(chatId, messageId, {
        caption: html,
        ...HTML,
      });
    } else {
      await api.editMessageText(chatId, messageId, html, textOptions());
    }
  } catch (error) {
    // It already is what it should be.
    if (isUnchanged(error)) return;
    if (html === null || readFailure(error).failure !== "rejected") throw error;
    logTelegramError("edit", error);
    await editMessage(api, chatId, { messageId, isCaption }, null);
  }
}

const isUnchanged = (error: unknown) =>
  error instanceof GrammyError &&
  /message is not modified/i.test(error.description);

/** For the outbox. */
export function createSender(
  telegram: Telegram,
  movedGroup: number | null = null,
): Sender {
  const api = telegramApi(telegram);
  return {
    telegram,
    movedGroup,
    send: (chatId, message) => sendMessage(api, chatId, message),
    edit: (chatId, message, html) => editMessage(api, chatId, message, html),
  };
}
