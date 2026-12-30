import { GrammyError, InputFile, type Api } from "grammy";
import { messages } from "@/messages";
import { logTelegramError, readFailure, telegramApi } from "./telegram-api";
import type { OrderLocation } from "./admin-types";
import { makeCollage } from "./telegram-collage";
import type { Telegram } from "./telegram-config";
import type { Sender } from "./telegram-outbox";
import { readPicture, type PictureName } from "./telegram-pictures";
import {
  MAX_CAPTION,
  splitHtml,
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
 * its own, and one that is too long for that as several, with the buttons under
 * the last. A picture that is missing or refused never holds the text back.
 */
export async function sendMessage(
  api: Api,
  chatId: number,
  message: Message,
): Promise<SentMessage> {
  const { buttons, room = 0 } = message;
  let { html } = message;
  if (message.file || message.picture || message.products) {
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
      const { failure } = readFailure(error);
      // An upload can be too slow where a text still gets through.
      const isTooSlow = failure === "unreachable" && message.products;
      if (failure !== "rejected" && !isTooSlow) throw error;
      logTelegramError("picture", error);
      if (message.file) {
        html += `\n\n⚠️ ${messages.telegram.bot.admin.fileRefused}`;
      }
    }
  }
  const parts = splitHtml(html, room);
  for (const part of parts.slice(0, -1)) {
    await api.sendMessage(chatId, part, textOptions());
  }
  const last = parts.at(-1) ?? "";
  const sent = await api.sendMessage(chatId, last, textOptions(buttons));
  return { messageId: sent.message_id, isCaption: false };
}

/** Null when there is nothing to send. */
async function sendMedia(
  api: Api,
  chatId: number,
  { file, picture, products }: Message,
  caption: Parameters<Api["sendPhoto"]>[2],
): Promise<number | null> {
  if (file) {
    // Telegram sends a file on only as what it was.
    const sent = file.isDocument
      ? await api.sendDocument(chatId, file.fileId, caption)
      : await api.sendPhoto(chatId, file.fileId, caption);
    return sent.message_id;
  }
  if (products) {
    const data = await makeCollage(products);
    if (!data) return null;
    const upload = new InputFile(data, "buyurtma.jpg");
    return (await api.sendPhoto(chatId, upload, caption)).message_id;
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

/** Changes the text and the buttons; null only takes the buttons off. */
export async function editMessage(
  api: Api,
  chatId: number,
  { messageId, isCaption }: SentMessage,
  message: Message | null,
): Promise<void> {
  const buttons = message?.buttons ?? [];
  const markup = buttons.length > 0 && { reply_markup: keyboard(buttons) };
  const editButtons = () =>
    api.editMessageReplyMarkup(chatId, messageId, { ...markup });
  try {
    if (!message) {
      await editButtons();
    } else if (isCaption) {
      await api.editMessageCaption(chatId, messageId, {
        caption: message.html,
        ...HTML,
        ...markup,
      });
    } else {
      // The buttons are under the last part.
      const text = splitHtml(message.html, message.room).at(-1) ?? "";
      await api.editMessageText(chatId, messageId, text, textOptions(buttons));
    }
  } catch (error) {
    // It already is what it should be.
    if (isUnchanged(error)) return;
    if (!message || readFailure(error).failure !== "rejected") throw error;
    logTelegramError("edit", error);
    await editButtons().catch((again: unknown) => {
      if (!isUnchanged(again)) throw again;
    });
  }
}

/** A pin of its own; a location has no text. */
export async function sendLocation(
  api: Api,
  chatId: number,
  { lat, lng }: OrderLocation,
  replyTo: number | null,
): Promise<void> {
  await api.sendLocation(chatId, lat, lng, {
    ...(replyTo !== null && {
      reply_parameters: {
        message_id: replyTo,
        allow_sending_without_reply: true,
      },
    }),
  });
}

const isUnchanged = (error: unknown) =>
  error instanceof GrammyError &&
  /message is not modified/i.test(error.description);

/** For the outbox. */
export function createSender(telegram: Telegram): Sender {
  const api = telegramApi(telegram);
  return {
    telegram,
    send: (chatId, message) => sendMessage(api, chatId, message),
    sendLocation: (chatId, location, replyTo) =>
      sendLocation(api, chatId, location, replyTo),
    edit: (chatId, sent, message) => editMessage(api, chatId, sent, message),
  };
}
