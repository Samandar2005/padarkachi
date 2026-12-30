import { Bot, InlineKeyboard } from "grammy";
import type { Db } from "@/db/client";
import { messages } from "@/messages";
import { clientOptions } from "./telegram-api";
import type { Telegram } from "./telegram-config";
import { linkOrder } from "./telegram-customers";
import { retryBlocked } from "./telegram-outbox";
import type { Message } from "./telegram-texts";

const text = messages.telegram.bot;

/** How every message of ours is sent, whoever sends it. */
export function messageOptions(button: Message["button"]) {
  const keyboard = new InlineKeyboard();
  if (button?.kind === "web_app") keyboard.webApp(button.text, button.url);
  if (button?.kind === "url") keyboard.url(button.text, button.url);
  return {
    parse_mode: "HTML" as const,
    link_preview_options: { is_disabled: true },
    ...(button && { reply_markup: keyboard }),
  };
}

/** Answers to what people write. Orders are announced by the outbox instead. */
export function createBot(
  telegram: Telegram,
  db: Db,
  {
    botInfo,
    wakeSender,
  }: { botInfo: Bot["botInfo"]; wakeSender: () => void },
): Bot {
  const { appUrl } = telegram;
  const bot = new Bot(telegram.token, {
    client: clientOptions(telegram),
    botInfo,
  });
  const shopButton = messageOptions(
    appUrl ? { text: text.openShop, url: `${appUrl}/`, kind: "web_app" } : null,
  );

  // The owner needs the id for `.env`. Nothing else is ever said in a group.
  bot.chatType(["group", "supergroup"]).command("id", (ctx) =>
    ctx.reply(`${text.chatId} <code>${ctx.chat.id}</code>`, {
      parse_mode: "HTML",
    }),
  );

  const chat = bot.chatType("private");
  chat.command("start", async (ctx) => {
    const order = ctx.match && (await linkOrder(db, ctx.from, ctx.match, appUrl));
    await (order
      ? ctx.reply(order.html, messageOptions(order.button))
      : ctx.reply(text.greeting, shopButton));
  });
  // Telegram's own note about `requestWriteAccess` in the Mini App.
  chat.on("message:write_access_allowed", async (ctx) => {
    await retryBlocked(db, ctx.from.id);
    wakeSender();
  });
  chat.on("message", (ctx) => ctx.reply(text.hint, shopButton));
  return bot;
}
