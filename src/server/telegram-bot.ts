import { and, eq } from "drizzle-orm";
import { Bot, type CallbackQueryContext, type Context } from "grammy";
import type { Db } from "@/db/client";
import { telegramReasonQuestions } from "@/db/schema";
import { formatPrice } from "@/lib/format";
import { messages } from "@/messages";
import { connectAdmin, findConnectedAdmin } from "./admin-telegram";
import type { Admin } from "./auth";
import { parseId } from "./input";
import {
  listOrdersToDeliver,
  setOrderLocation,
  startAskingLocation,
  stopAskingLocation,
} from "./order-location";
import { changeOrderStatus } from "./orders";
import {
  decidePayment,
  listPayableOrders,
  listWaitingReceipts,
  takeReceipt,
  type ReceiptFile,
} from "./payments";
import { WindowCounter } from "./rate-limit";
import { getShopInfo } from "./shop";
import { clientOptions } from "./telegram-api";
import type { Telegram } from "./telegram-config";
import { linkOrder } from "./telegram-customers";
import {
  receiptMessage,
  rememberCopy,
  rememberOrderCopy,
  retryBlocked,
} from "./telegram-outbox";
import { readReceiptFile } from "./telegram-receipt";
import {
  keyboard,
  sendMessage,
  textOptions,
  type SentMessage,
} from "./telegram-send";
import { panelUrl, showMenu } from "./telegram-setup";
import {
  clip,
  decisionButtons,
  escapeHtml,
  getMessageOrder,
  getMessageReceipt,
  panelButtons,
  reasonButtons,
  receiptResult,
  type Button,
  type Message,
} from "./telegram-texts";

const text = messages.telegram.bot;

type PrivateChat = Context & {
  chat: { id: number };
  from: NonNullable<Context["from"]>;
};
type Pressed = CallbackQueryContext<Context>;

const HOUR = 60 * 60 * 1000;
const MAX_RECEIPTS_PER_HOUR = 10;
const received = new WindowCounter(HOUR);
const MAX_LOCATIONS_PER_HOUR = 10;
const located = new WindowCounter(HOUR);
/** An album comes as one message per picture. */
const albums = new WindowCounter(HOUR);

/** `/tolovlar` shows so many at once. */
const MAX_SHOWN = 5;
/** Telegram's limit for the answer to a button. */
const MAX_ANSWER = 200;

/** Gone after one press on some phones, hidden on others: so take it away. */
const locationKeyboard = {
  keyboard: [[{ text: text.location.button, request_location: true }]],
  resize_keyboard: true,
  one_time_keyboard: true,
};
const withoutKeyboard = {
  ...textOptions(),
  reply_markup: { remove_keyboard: true as const },
};

/** What a link from the admin panel starts the bot with. */
export const ADMIN_PAYLOAD = "admin_";

/** Answers to what people write and press. The outbox tells the news. */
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
  const send = (ctx: Context & { chat: { id: number } }, message: Message) =>
    sendMessage(ctx.api, ctx.chat.id, message);

  const shopButtons: Button[][] = appUrl
    ? [[{ text: text.openShop, webApp: `${appUrl}/` }]]
    : [];
  const adminButtons: Button[][] = appUrl
    ? [
        [{ text: text.admin.openPanel, webApp: panelUrl(appUrl) }],
        [{ text: text.admin.openShop, webApp: `${appUrl}/` }],
      ]
    : [];

  // Everything is between the bot and one person. In a group it does nothing;
  // an old button there is answered, or it would go on turning.
  bot.on("callback_query", async (ctx, next) => {
    if (ctx.chat?.type === "private") await next();
    else await ctx.answerCallbackQuery();
  });

  const chat = bot.chatType("private");

  /* Reasons that an admin writes */

  chat.on("message:text", async (ctx, next) => {
    const question = ctx.message.reply_to_message;
    if (question?.from?.id !== ctx.me.id) return next();
    const receiptId = await findQuestion(db, ctx.chat.id, question.message_id);
    if (receiptId === null) return next();
    const admin = await findConnectedAdmin(db, ctx.from.id);
    if (!admin) return;

    const receipt = await getMessageReceipt(db, receiptId);
    if (!receipt) return;
    const result = await decidePayment(
      db,
      { orderId: receipt.orderId, adminId: admin.id },
      { action: "reject", receiptId, reason: ctx.message.text },
      new Date(),
      telegram,
    );
    const answer = result.ok
      ? `❌ ${text.admin.done.rejected}`
      : result.error.code === "invalid_reject_reason"
        ? text.admin.badReason
        : await explain(receiptId);
    await ctx.reply(answer, {
      reply_parameters: {
        message_id: ctx.message.message_id,
        allow_sending_without_reply: true,
      },
    });
    wakeSender();
  });

  /* The button for the location goes away when they write something else */

  chat.on("message", async (ctx, next) => {
    const { message } = ctx;
    const isOther = !(
      message.location ||
      message.photo ||
      message.document ||
      message.write_access_allowed
    );
    if (!isOther || !(await stopAskingLocation(db, ctx.from.id))) return next();
    await ctx.reply(text.location.skipped, withoutKeyboard);
    if (message.text?.startsWith("/")) await next();
  });

  chat.command("start", async (ctx) => {
    const payload = ctx.match;
    if (payload.startsWith(ADMIN_PAYLOAD)) {
      await connect(ctx, payload.slice(ADMIN_PAYLOAD.length));
    } else {
      const order =
        payload && (await linkOrder(db, ctx.from, payload, telegram));
      await (order ? send(ctx, order) : greet(ctx));
    }
    if (await findConnectedAdmin(db, ctx.from.id)) {
      await showMenu(ctx.api, telegram, ctx.chat.id, { admin: true });
    }
    // Whoever had blocked the bot comes back this way.
    await retryBlocked(db, ctx.from.id);
    wakeSender();
  });

  async function connect(ctx: PrivateChat, code: string) {
    const connected = await connectAdmin(db, ctx.from, code);
    if (!connected) {
      await ctx.reply(text.admin.badLink);
      return;
    }
    await send(ctx, {
      html: text.admin.connected(escapeHtml(connected.admin.name)),
      buttons: adminButtons,
    });
    if (connected.previous !== null) {
      await showMenu(ctx.api, telegram, connected.previous, { admin: false });
    }
  }

  async function greet(ctx: PrivateChat) {
    const admin = await findConnectedAdmin(db, ctx.from.id);
    if (!admin) {
      const html = text.greeting;
      await send(ctx, { html, buttons: shopButtons, picture: "salom" });
      return;
    }
    const { total } = await listWaitingReceipts(db, 1);
    await send(ctx, {
      html: `${text.admin.greeting(escapeHtml(admin.name))}\n\n${text.admin.waiting(total)}`,
      buttons: adminButtons,
      picture: "salom",
    });
  }

  chat.command("tolovlar", async (ctx, next) => {
    if (!(await findConnectedAdmin(db, ctx.from.id))) return next();
    const { ids, total } = await listWaitingReceipts(db, MAX_SHOWN);
    for (const id of ids) {
      const receipt = await getMessageReceipt(db, id);
      const order = receipt && (await getMessageOrder(db, receipt.orderId));
      // Decided on since the list was made.
      if (!order || receipt.state !== "waiting") continue;
      const sent = await send(
        ctx,
        await receiptMessage(db, telegram, order, receipt),
      );
      await rememberCopy(db, id, ctx.chat.id, sent);
    }
    if (total === 0) await ctx.reply(text.admin.nothingWaits);
    if (total > ids.length) {
      await ctx.reply(text.admin.moreWait(total - ids.length));
    }
    wakeSender();
  });

  chat.on(["message:photo", "message:document"], async (ctx) => {
    const { message, from } = ctx;
    const now = Date.now();
    const album = message.media_group_id;
    if (album && albums.add(`${from.id} ${album}`, now) > 1) return;
    const count = received.add(String(from.id), now);
    if (count > MAX_RECEIPTS_PER_HOUR) {
      if (count === MAX_RECEIPTS_PER_HOUR + 1) {
        await ctx.reply(text.receipt.tooMany);
      }
      return;
    }
    const file = readReceiptFile(message);
    if (!file) {
      await ctx.reply(text.receipt.badFile);
      return;
    }

    const open = await listPayableOrders(db, from.id);
    const unpaid = open.filter(({ payment }) => payment === "pending");
    // Without one that waits for money, it can be a better picture of a receipt
    // that nobody has checked yet.
    const choices = unpaid.length > 0 ? unpaid : open;
    const [only] = choices;
    if (choices.length > 1) {
      // The question is a reply to the file, which is how the button finds it.
      await ctx.reply(text.receipt.whichOrder, {
        ...textOptions(orderChoices(choices, "for")),
        reply_parameters: { message_id: message.message_id },
      });
      return;
    }
    const taken = only && (await take(only.id, from.id, file));
    if (!taken) {
      const html = text.receipt.noOrder(await shopPhone());
      await ctx.reply(html, textOptions());
      return;
    }
    const asks = await startAskingLocation(db, {
      orderId: only.id,
      telegramId: from.id,
    });
    const html = [
      taken,
      ...(album ? [text.receipt.album] : []),
      ...(asks ? [text.location.ask] : []),
    ].join("\n\n");
    await ctx.reply(html, {
      ...textOptions(),
      ...(asks && { reply_markup: locationKeyboard }),
    });
  });

  chat.on("message:location", async (ctx) => {
    const { message, from } = ctx;
    const count = located.add(String(from.id), Date.now());
    if (count > MAX_LOCATIONS_PER_HOUR) {
      if (count === MAX_LOCATIONS_PER_HOUR + 1) {
        await ctx.reply(text.location.tooMany);
      }
      return;
    }
    const choices = await listOrdersToDeliver(db, from.id);
    const [only] = choices;
    if (choices.length > 1) {
      // As with receipts, the button finds the location by the reply.
      await ctx.reply(text.location.whichOrder, {
        ...textOptions(orderChoices(choices, "at")),
        reply_parameters: { message_id: message.message_id },
      });
      return;
    }
    const taken =
      only && (await takeLocation(only.id, from.id, message.location));
    await stopAskingLocation(db, from.id);
    await ctx.reply(taken || text.location.noOrder, withoutKeyboard);
  });

  /** The answer to a location, or null when the order needs none. */
  async function takeLocation(
    orderId: number,
    telegramId: number,
    { latitude, longitude }: { latitude: number; longitude: number },
  ): Promise<string | null> {
    const location = { lat: latitude, lng: longitude };
    const result = await setOrderLocation(
      db,
      { orderId, telegramId, location },
      new Date(),
      telegram,
    );
    if (!result.ok) return null;
    wakeSender();
    return text.location.taken(text.order(result.value.orderNumber));
  }

  /** The answer to a receipt, or null when the order needs none. */
  async function take(
    orderId: number,
    telegramId: number,
    file: ReceiptFile,
  ): Promise<string | null> {
    const result = await takeReceipt(
      db,
      { orderId, telegramId, file },
      new Date(),
      telegram,
    );
    if (!result.ok) return null;
    wakeSender();
    return text.receipt.taken(text.order(result.value.orderNumber));
  }

  async function shopPhone() {
    const { phone } = await getShopInfo(db);
    return phone && escapeHtml(phone);
  }

  // Telegram's own note about `requestWriteAccess` in the Mini App.
  chat.on("message:write_access_allowed", async (ctx) => {
    await retryBlocked(db, ctx.from.id);
    wakeSender();
  });
  chat.on("message", (ctx) => ctx.reply(text.hint, textOptions(shopButtons)));

  /* Buttons of customers */

  press(/^for:(\d+)$/, async (ctx, orderId) => {
    const question = ctx.callbackQuery.message;
    const original =
      question && "reply_to_message" in question
        ? question.reply_to_message
        : undefined;
    const file = original && readReceiptFile(original);
    if (!file) {
      await refuse(ctx, text.receipt.fileLost);
      return;
    }
    const taken = await take(orderId, ctx.from.id, file);
    if (!taken) {
      await refuse(ctx, text.receipt.notNeeded);
      return;
    }
    await ctx.answerCallbackQuery();
    await ctx.editMessageText(taken, textOptions());
    const telegramId = ctx.from.id;
    if (await startAskingLocation(db, { orderId, telegramId })) {
      await ctx.reply(text.location.ask, {
        ...textOptions(),
        reply_markup: locationKeyboard,
      });
    }
  });

  press(/^at:(\d+)$/, async (ctx, orderId) => {
    const question = ctx.callbackQuery.message;
    const location =
      question && "reply_to_message" in question
        ? question.reply_to_message?.location
        : undefined;
    if (!location) {
      await refuse(ctx, text.location.lost);
      return;
    }
    const taken = await takeLocation(orderId, ctx.from.id, location);
    if (!taken) {
      await refuse(ctx, text.location.notNeeded);
      return;
    }
    await ctx.answerCallbackQuery();
    await stopAskingLocation(db, ctx.from.id);
    // Only a new message can take the button for the location away.
    await ctx.editMessageReplyMarkup();
    await ctx.reply(taken, withoutKeyboard);
  });

  press(/^again:(\d+)$/, async (ctx, orderId) => {
    const open = await listPayableOrders(db, ctx.from.id);
    const order = open.find(({ id }) => id === orderId);
    if (!order) {
      await refuse(ctx, text.receipt.notNeeded);
      return;
    }
    await ctx.answerCallbackQuery();
    await ctx.reply(text.receipt.sendAgain(text.order(order.orderNumber)), {
      reply_markup: {
        force_reply: true,
        input_field_placeholder: text.receipt.placeholder,
      },
    });
  });

  /* Buttons of admins */

  pressAsAdmin(/^ok:(\d+)$/, (ctx, admin, receiptId) =>
    decide(ctx, admin, receiptId, null),
  );
  pressAsAdmin(/^why:(\d+):(\d)$/, async (ctx, admin, receiptId) => {
    const reason = text.admin.reasons[Number(ctx.match[2])];
    if (reason) await decide(ctx, admin, receiptId, reason);
    else await refuse(ctx, text.admin.gone);
  });
  pressAsAdmin(/^no:(\d+)$/, (ctx, _admin, receiptId) =>
    changeButtons(ctx, receiptId, reasonButtons(receiptId)),
  );
  pressAsAdmin(/^back:(\d+)$/, (ctx, _admin, receiptId) =>
    changeButtons(ctx, receiptId, [
      ...decisionButtons(receiptId),
      ...panelButtons(appUrl),
    ]),
  );
  pressAsAdmin(/^other:(\d+)$/, async (ctx, admin, receiptId) => {
    const receipt = await stillWaiting(ctx, receiptId);
    const order = receipt && (await getMessageOrder(db, receipt.orderId));
    if (!order || !ctx.chat) return;
    await ctx.answerCallbackQuery();
    const question = await ctx.reply(
      `✏️ ${escapeHtml(admin.name)}, ${text.admin.askReason(text.order(order.orderNumber))}`,
      {
        parse_mode: "HTML",
        reply_markup: {
          force_reply: true,
          input_field_placeholder: text.admin.reasonPlaceholder,
        },
      },
    );
    await db.insert(telegramReasonQuestions).values({
      chatId: ctx.chat.id,
      messageId: question.message_id,
      receiptId,
    });
  });
  pressAsAdmin(/^way:(\d+)$/, (ctx, admin, orderId) =>
    moveOn(ctx, admin, orderId, "on_the_way"),
  );
  pressAsAdmin(/^done:(\d+)$/, (ctx, admin, orderId) =>
    moveOn(ctx, admin, orderId, "delivered"),
  );
  bot.on("callback_query", (ctx) => ctx.answerCallbackQuery());

  /** The next step of a paid order, as the panel does it. */
  async function moveOn(
    ctx: Pressed,
    admin: Admin,
    orderId: number,
    to: "on_the_way" | "delivered",
  ) {
    const { done, already } = text.admin.paid;
    const result = await changeOrderStatus(
      db,
      { orderId, adminId: admin.id, to },
      new Date(),
      telegram,
    );
    if (!result.ok && result.error.code === "order_not_found") {
      await refuse(ctx, text.admin.gone);
      return;
    }
    // Also after a refusal: this copy still has a button that it should not.
    const { message } = ctx.callbackQuery;
    if (message && message.date !== 0) {
      await rememberOrderCopy(
        db,
        { id: orderId },
        message.chat.id,
        sentMessage(message),
      );
    }
    if (result.ok) await ctx.answerCallbackQuery(done[to]);
    else {
      const { error } = result;
      const from = error.code === "invalid_transition" ? error.from : "new";
      await refuse(ctx, already[from]);
    }
    wakeSender();
  }

  /** Rejects with a reason, approves without one. */
  async function decide(
    ctx: Pressed,
    admin: Admin,
    receiptId: number,
    reason: string | null,
  ) {
    const receipt = await getMessageReceipt(db, receiptId);
    if (!receipt) {
      await refuse(ctx, text.admin.gone);
      return;
    }
    const result = await decidePayment(
      db,
      { orderId: receipt.orderId, adminId: admin.id },
      reason === null
        ? { action: "approve", receiptId }
        : { action: "reject", receiptId, reason },
      new Date(),
      telegram,
    );
    if (result.ok) {
      const { approved, rejected } = text.admin.done;
      await rememberPressed(ctx, receiptId);
      await ctx.answerCallbackQuery(reason === null ? approved : rejected);
    } else {
      await refuseDecided(ctx, receiptId);
    }
    wakeSender();
  }

  /** The receipt, or null after telling the admin what has become of it. */
  async function stillWaiting(ctx: Pressed, receiptId: number) {
    const receipt = await getMessageReceipt(db, receiptId);
    if (receipt?.state === "waiting") return receipt;
    if (receipt) await refuseDecided(ctx, receiptId);
    else await refuse(ctx, text.admin.gone);
    return null;
  }

  async function changeButtons(
    ctx: Pressed,
    receiptId: number,
    buttons: Button[][],
  ) {
    const receipt = await stillWaiting(ctx, receiptId);
    if (!receipt) return;
    await ctx.answerCallbackQuery();
    await ctx.editMessageReplyMarkup({
      reply_markup: keyboard(buttons),
    });
    // Another admin may have decided just before the buttons were put back.
    const after = await getMessageReceipt(db, receiptId);
    if (after?.state === "waiting") return;
    await rememberPressed(ctx, receiptId);
    wakeSender();
  }

  async function refuseDecided(ctx: Pressed, receiptId: number) {
    await rememberPressed(ctx, receiptId);
    await refuse(ctx, await explain(receiptId));
    wakeSender();
  }

  async function explain(receiptId: number): Promise<string> {
    const receipt = await getMessageReceipt(db, receiptId);
    const result = receipt && receiptResult(receipt);
    return result
      ? clip(text.admin.already(result), MAX_ANSWER)
      : text.admin.gone;
  }

  /** So that the buttons come off this message even if it was lost track of. */
  async function rememberPressed(ctx: Pressed, receiptId: number) {
    const { message } = ctx.callbackQuery;
    // Date 0 stands for a message that the bot cannot reach any more.
    if (!message || message.date === 0) return;
    await rememberCopy(db, receiptId, message.chat.id, sentMessage(message));
  }

  /** Every press is answered, or the button would go on turning. */
  function press(
    data: RegExp,
    handle: (ctx: Pressed, id: number) => Promise<void>,
  ) {
    bot.callbackQuery(data, async (ctx) => {
      try {
        // Anybody can send made-up data, so this need not be an id.
        const id = parseId(ctx.match[1] ?? "");
        if (id === null) await refuse(ctx, text.admin.gone);
        else await handle(ctx, id);
      } catch (error) {
        await refuse(ctx, text.admin.failed).catch(() => {});
        throw error;
      }
    });
  }

  function pressAsAdmin(
    data: RegExp,
    handle: (ctx: Pressed, admin: Admin, receiptId: number) => Promise<void>,
  ) {
    press(data, async (ctx, receiptId) => {
      const admin = await findConnectedAdmin(db, ctx.from.id);
      if (admin) await handle(ctx, admin, receiptId);
      else await refuse(ctx, text.admin.strangers);
    });
  }

  return bot;
}

const orderChoices = (
  orders: { id: number; orderNumber: number; total: number }[],
  action: "for" | "at",
): Button[][] =>
  orders.map(({ id, orderNumber, total }) => [
    {
      text: text.receipt.choice(text.order(orderNumber), formatPrice(total)),
      data: `${action}:${id}`,
    },
  ]);

const sentMessage = (message: { message_id: number }): SentMessage => ({
  messageId: message.message_id,
  isCaption: "photo" in message || "document" in message,
});

const refuse = (ctx: Context, why: string) =>
  ctx.answerCallbackQuery({ text: why, show_alert: true });

async function findQuestion(
  db: Db,
  chatId: number,
  messageId: number,
): Promise<number | null> {
  const [question] = await db
    .select({ receiptId: telegramReasonQuestions.receiptId })
    .from(telegramReasonQuestions)
    .where(
      and(
        eq(telegramReasonQuestions.chatId, chatId),
        eq(telegramReasonQuestions.messageId, messageId),
      ),
    );
  return question?.receiptId ?? null;
}
