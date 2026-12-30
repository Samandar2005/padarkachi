/**
 * A stand-in for Telegram on this computer, for trying the bot, the messages
 * and the Mini App without a real bot. The tests use its parts as well.
 *
 *   1. npx tsx scripts/fake-telegram.ts
 *      It prints the variables for the next step and every call it receives.
 *   2. In another terminal, with those variables set (not in `.env`), run
 *      `npm run dev -- --port 3100` or `npm run build` and
 *      `npm start -- --port 3100`.
 *      For the payment, write a card in the settings of the admin panel.
 *   3. Open http://localhost:3190: the chat on the left, the shop on the right,
 *      in a frame, as in Telegram Web. The person at the top is who you are:
 *      a customer, the shop's admin, or somebody else.
 *   4. To become an admin: sign in on http://localhost:3100/admin, make the
 *      link in the settings, and as "Egasi" send the bot its last part, such
 *      as `/start admin_...`. New receipts and paid orders then come with their
 *      buttons.
 *
 * Other ports: `npx tsx scripts/fake-telegram.ts <port> <shop origin>`.
 *
 * Harmless in production: nothing imports it there, it listens on this computer
 * only, it knows no real token, and the site accepts TELEGRAM_API_ROOT only on
 * this computer.
 */
import { createHmac } from "node:crypto";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { pathToFileURL } from "node:url";
import { webhookSecret } from "@/server/telegram-config";

/** Has the shape of a token and belongs to nobody. */
export const FAKE_TOKEN = `1000000001:${"FAKE-token-".repeat(3)}aa`;

export type FakeUser = {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  allows_write_to_pm?: boolean;
};

/** Signs launch data the way Telegram does, for any token given here. */
export function signInitData(
  token: string,
  user: FakeUser,
  { signedAt = new Date(), extra = {} as Record<string, string> } = {},
): string {
  const fields: Record<string, string> = {
    auth_date: String(Math.floor(signedAt.getTime() / 1000)),
    query_id: "AAFAKE",
    user: JSON.stringify(user),
    ...extra,
  };
  const checked = Object.keys(fields)
    .sort()
    .map((name) => `${name}=${fields[name]}`)
    .join("\n");
  const key = createHmac("sha256", "WebAppData").update(token).digest();
  const hash = createHmac("sha256", key).update(checked).digest("hex");
  return new URLSearchParams({ ...fields, hash }).toString();
}

/* The Bot API */

export type Call = { method: string; payload: Record<string, unknown> };

export type Sent = {
  message_id: number;
  chat_id: unknown;
  text: unknown;
  photo?: unknown;
  document?: unknown;
  latitude?: unknown;
  longitude?: unknown;
  reply_parameters?: unknown;
  reply_markup?: unknown;
};

type Failure = {
  error_code: number;
  description: string;
  parameters?: { retry_after?: number };
};

/** `drop` closes the connection without an answer; null means success. */
export type Reaction = Failure | "drop" | null;

const BOT = {
  id: 1000000001,
  is_bot: true,
  first_name: "PADARKA UZ",
  username: "padarka_fake_bot",
};

const isSending = (method: string) =>
  method === "sendMessage" ||
  method === "sendPhoto" ||
  method === "sendDocument" ||
  method === "sendLocation";

/** What a photo or a file is called after it has been sent once. */
const fileIds = (given: unknown, id: number) => ({
  file_id: typeof given === "string" ? given : `sent-${id}`,
  file_unique_id: typeof given === "string" ? `u-${given}` : `u-sent-${id}`,
});

function success({ method, payload }: Call, id: number): unknown {
  if (isSending(method)) {
    const { photo, document, latitude, longitude } = payload;
    return {
      message_id: id,
      date: Math.floor(Date.now() / 1000),
      chat: { id: payload.chat_id },
      text: payload.text,
      caption: payload.caption,
      ...(photo !== undefined && {
        photo: [{ ...fileIds(photo, id), width: 1280, height: 640 }],
      }),
      ...(document !== undefined && { document: fileIds(document, id) }),
      ...(latitude !== undefined && { location: { latitude, longitude } }),
    };
  }
  switch (method) {
    case "getMe":
      return BOT;
    case "getFile":
      return {
        ...fileIds(payload.file_id, id),
        file_path: `files/${String(payload.file_id)}`,
      };
    default:
      return true;
  }
}

/** What came in an upload, by what the payload says about it. */
const uploads = new WeakMap<object, Buffer>();

async function readBody(request: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

/** Uploads come as a form; every other call is JSON. */
async function readPayload(
  request: IncomingMessage,
  body: Buffer,
): Promise<Call["payload"]> {
  if (body.length === 0) return {};
  const type = request.headers["content-type"] ?? "";
  if (!type.startsWith("multipart/")) {
    return JSON.parse(body.toString("utf8")) as Call["payload"];
  }
  const form = await new Response(new Uint8Array(body), {
    headers: { "content-type": type },
  }).formData();
  const payload: Call["payload"] = {};
  for (const [name, value] of form) {
    if (typeof value !== "string") {
      const about = { upload: value.name, size: value.size };
      uploads.set(about, Buffer.from(await value.arrayBuffer()));
      payload[name] = about;
    } else if (name === "text" || name === "caption" || /^attach:/.test(value)) {
      payload[name] = value;
    } else {
      try {
        payload[name] = JSON.parse(value);
      } catch {
        payload[name] = value;
      }
    }
  }
  // "attach://x" stands for the file sent along under the name x.
  for (const [name, value] of Object.entries(payload)) {
    const file = /^attach:\/\/(.+)$/.exec(String(value))?.[1];
    if (file) payload[name] = payload[file];
  }
  return payload;
}

type Answer = { type: string; body: string | Buffer };
type Page = (path: URL, body: string) => Promise<Answer | null>;

/** Answers every method with success, unless `react` says otherwise. */
export async function startFakeApi({
  port = 0,
  react = () => null,
  onCall = () => {},
  file = () => null,
  page,
}: {
  port?: number;
  react?: (call: Call) => Reaction;
  /** `id` is the `message_id` of what has just been sent. */
  onCall?: (call: Call, id: number) => void;
  /** The content of a file by its `file_id`; null answers 404. */
  file?: (fileId: string) => Buffer | null;
  page?: Page;
} = {}) {
  const calls: Call[] = [];
  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const body = await readBody(request);
    const wanted = /^\/file\/bot[^/]+\/files\/(.+)$/.exec(url.pathname)?.[1];
    if (wanted) {
      const data = file(decodeURIComponent(wanted));
      // Telegram does not say what the file is.
      response
        .writeHead(data ? 200 : 404, {
          "Content-Type": "application/octet-stream",
        })
        .end(data);
      return;
    }
    const method = /^\/bot[^/]+\/(\w+)$/.exec(url.pathname)?.[1];
    if (!method) {
      const found = await page?.(url, body.toString("utf8"));
      response
        .writeHead(found ? 200 : 404, {
          "Content-Type": found?.type ?? "text/plain",
        })
        .end(found?.body);
      return;
    }

    const call = { method, payload: await readPayload(request, body) };
    calls.push(call);
    const id = calls.length;
    onCall(call, id);
    const reaction = react(call);
    if (reaction === "drop") {
      request.socket.destroy();
      return;
    }
    response
      .writeHead(reaction?.error_code ?? 200, {
        "Content-Type": "application/json",
      })
      .end(
        JSON.stringify(
          reaction
            ? { ok: false, ...reaction }
            : { ok: true, result: success(call, id) },
        ),
      );
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  return {
    root: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    calls,
    /** Everything sent so far; `text` is the caption of a photo or a file. */
    sent: (): Sent[] =>
      calls.flatMap(({ method, payload }, index) =>
        isSending(method)
          ? [
              {
                ...payload,
                chat_id: payload.chat_id,
                text: payload.text ?? payload.caption,
                message_id: index + 1,
              },
            ]
          : [],
      ),
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}

/* Updates */

let lastUpdate = Math.floor(Date.now() / 1000);

/** A message as Telegram would report it to the webhook. */
export function textUpdate(
  from: FakeUser,
  text: string,
  group?: number,
  content: object = {},
) {
  const command = /^\/\w+(?:@\w+)?/.exec(text)?.[0];
  return messageUpdate(from, group, {
    text,
    ...(command && {
      entities: [{ type: "bot_command", offset: 0, length: command.length }],
    }),
    ...content,
  });
}

export function messageUpdate(
  from: FakeUser,
  group: number | undefined,
  content: object,
) {
  return {
    update_id: ++lastUpdate,
    message: {
      message_id: lastUpdate,
      date: Math.floor(Date.now() / 1000),
      from: { is_bot: false, ...from },
      chat: group
        ? { id: group, type: "supergroup", title: "Buyurtmalar" }
        : { id: from.id, type: "private", first_name: from.first_name },
      ...content,
    },
  };
}

export const locationOf = (latitude: number, longitude: number) => ({
  location: { latitude, longitude },
});

/** The same file keeps its `unique` when it is sent again. */
export function photoOf(id: string, unique = `u-${id}`) {
  const size = (name: string, width: number) => ({
    file_id: `${id}-${name}`,
    file_unique_id: `${unique}-${name}`,
    width,
    height: width * 2,
    file_size: width * 100,
  });
  return { photo: [size("small", 90), size("large", 800)] };
}

export const documentOf = (
  id: string,
  mime = "application/pdf",
  size = 50_000,
) => ({
  document: {
    file_id: id,
    file_unique_id: `u-${id}`,
    file_name: "chek",
    mime_type: mime,
    file_size: size,
  },
});

/** A message of the bot, for replies to it and for buttons under it. */
export const botMessage = (
  chat: number,
  messageId: number,
  content: object = { text: "..." },
) => ({
  message_id: messageId,
  date: Math.floor(Date.now() / 1000),
  from: BOT,
  chat:
    chat < 0
      ? { id: chat, type: "supergroup", title: "Buyurtmalar" }
      : { id: chat, type: "private", first_name: "..." },
  ...content,
});

export const pressUpdate = (
  from: FakeUser,
  data: string,
  message: object | undefined,
) => ({
  update_id: ++lastUpdate,
  callback_query: {
    id: String(lastUpdate),
    from: { is_bot: false, ...from },
    chat_instance: "1",
    data,
    message,
  },
});

/* The page with the chats and the frame, only when run as a script */

const REACTIONS: Record<string, Reaction> = {
  ishlaydi: null,
  "bloklangan (403)": {
    error_code: 403,
    description: "Forbidden: bot was blocked by the user",
  },
  "cheklov (429, 30 s)": {
    error_code: 429,
    description: "Too Many Requests: retry after 30",
    parameters: { retry_after: 30 },
  },
  "javob yo'q": "drop",
};

const PEOPLE: FakeUser[] = [
  {
    id: 777000111,
    first_name: "Aziza",
    last_name: "Karimova",
    username: "aziza_sinov",
  },
  { id: 777000222, first_name: "Egasi", username: "egasi_sinov" },
  { id: 777000333, first_name: "Begona" },
];

/** One message as the page shows it. */
type Shown = {
  id: number;
  chat: number;
  /** Null for the bot. */
  from: string | null;
  html: string;
  /** Address of the picture, or null. */
  picture: string | null;
  isPdf: boolean;
  buttons: Record<string, unknown>[][];
  /** Address of the place on a map, or null. */
  map?: string;
  /** What the bot was sent, to put it into replies. */
  content: object;
  replyTo?: number;
};

const mapOf = (lat: unknown, lng: unknown) =>
  `https://yandex.uz/maps/?pt=${String(lng)},${String(lat)}&z=17&l=map`;

const escape = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;");

/** What a bank's app shows after a transfer, more or less. */
async function samplePicture(id: string): Promise<Buffer> {
  const { default: sharp } = await import("sharp");
  const line = (y: number, text: string, size = 34) =>
    `<text x="60" y="${y}" font-family="Arial" font-size="${size}" fill="#222">${escape(text)}</text>`;
  return sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="1100">
        <rect width="720" height="1100" fill="#fff"/>
        <rect width="720" height="180" fill="#1d7a4d"/>
        <text x="60" y="110" font-family="Arial" font-size="48" fill="#fff">O'tkazma bajarildi</text>
        ${line(290, "NAMUNA CHEK", 56)}
        ${line(400, new Date().toLocaleString("ru-RU"))}
        ${line(470, "Karta: 8600 12** **** 1234")}
        ${line(540, `Fayl: ${id}`)}
      </svg>`,
    ),
  )
    .jpeg()
    .toBuffer();
}

/** The smallest PDF that viewers open. */
export function samplePdf(text = "NAMUNA CHEK"): Buffer {
  const content = `BT /F1 32 Tf 60 700 Td (${text}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let file = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => {
    const offset = file.length;
    file += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return String(offset).padStart(10, "0");
  });
  const table = file.length;
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  file += offsets.map((offset) => `${offset} 00000 n \n`).join("");
  file += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`;
  return Buffer.from(file, "latin1");
}

async function main() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Bu skript faqat sinov uchun.");
  }
  const port = Number(process.argv[2] ?? 3190);
  const shop = new URL(process.argv[3] ?? "http://localhost:3100").origin;
  let messages: Shown[] = [];
  const notes: { to: string; text: string }[] = [];
  /** By chat; the one under 0 is everybody's. */
  const menus = new Map<number, { text: string; url: string }>();
  const files = new Map<string, Buffer>();
  let mode = "ishlaydi";
  let lastFile = "";
  let queries = new Map<string, string>();
  /** The buttons in place of the keyboard, by chat. */
  const keyboards = new Map<number, { text: string }[][]>();

  const personOf = (url: URL) =>
    PEOPLE.find(({ id }) => id === Number(url.searchParams.get("as"))) ??
    (PEOPLE[0] as FakeUser);

  async function sendUpdate(update: object) {
    const response = await fetch(`${shop}/api/telegram/webhook`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Telegram-Bot-Api-Secret-Token": webhookSecret({ token: FAKE_TOKEN }),
      },
      body: JSON.stringify(update),
    });
    console.log(`-> webhook: ${response.status}`);
  }

  /** A person writes: shown on the page and told to the webhook. */
  async function write(
    from: FakeUser,
    content: object,
    shown: Partial<Shown>,
    replyTo?: number,
  ) {
    const chat = from.id;
    const original = messages.find(
      (message) => message.chat === chat && message.id === replyTo,
    );
    const update =
      "text" in content
        ? textUpdate(from, String(content.text))
        : messageUpdate(from, undefined, content);
    if (original) {
      Object.assign(update.message, {
        reply_to_message: botMessage(chat, original.id, original.content),
      });
    }
    messages.push({
      id: update.message.message_id,
      chat,
      from: from.first_name,
      html: "",
      picture: null,
      isPdf: false,
      buttons: [],
      content,
      ...shown,
    });
    await sendUpdate(update);
  }

  async function newPhoto(again = false) {
    if (!again || !lastFile) {
      lastFile = `foto-${files.size + 1}`;
      files.set(`${lastFile}-large`, await samplePicture(lastFile));
    }
    return photoOf(lastFile);
  }

  function onCall({ method, payload }: Call, id: number) {
    console.log(`<- ${method}`, JSON.stringify(payload));
    if (isSending(method)) {
      if (REACTIONS[mode]) return;
      const markup = payload.reply_markup as
        | {
            inline_keyboard?: Record<string, unknown>[][];
            keyboard?: { text: string }[][];
            remove_keyboard?: true;
          }
        | undefined;
      const chat = Number(payload.chat_id);
      if (markup?.keyboard) keyboards.set(chat, markup.keyboard);
      if (markup?.remove_keyboard) keyboards.delete(chat);
      const upload = payload.photo as { upload?: string } | string | undefined;
      const fileId = typeof upload === "string" ? upload : `sent-${id}`;
      const data = typeof upload === "object" && uploads.get(upload);
      if (data) files.set(fileId, data);
      const { text, caption, photo, document } = payload;
      const reply = payload.reply_parameters as
        | { message_id: number }
        | undefined;
      messages.push({
        id,
        chat,
        from: null,
        html: String(text ?? caption ?? ""),
        picture: photo
          ? `/file?id=${fileId}`
          : document
            ? `/file?id=${String(document)}`
            : null,
        isPdf: files.get(String(document))?.subarray(0, 4).toString() === "%PDF",
        buttons: markup?.inline_keyboard ?? [],
        ...(method === "sendLocation" && {
          map: mapOf(payload.latitude, payload.longitude),
        }),
        content: {
          text,
          caption,
          ...(photo !== undefined && { photo: [{ file_id: fileId }] }),
        },
        ...(reply && { replyTo: reply.message_id }),
      });
      return;
    }
    const { chat_id, message_id } = payload;
    const target = messages.find(
      (message) => message.chat === chat_id && message.id === message_id,
    );
    if (target && method.startsWith("editMessage")) {
      const markup = payload.reply_markup as
        | { inline_keyboard?: Record<string, unknown>[][] }
        | undefined;
      target.buttons = markup?.inline_keyboard ?? [];
      const html = payload.text ?? payload.caption;
      if (html !== undefined) target.html = String(html);
    }
    if (method === "answerCallbackQuery") {
      const to = queries.get(String(payload.callback_query_id)) ?? "?";
      if (payload.text) notes.push({ to, text: String(payload.text) });
    }
    if (method === "setChatMenuButton") {
      const button = payload.menu_button as {
        text?: string;
        web_app?: { url: string };
      };
      const chat = Number(chat_id ?? 0);
      if (button.web_app) {
        menus.set(chat, { text: button.text ?? "", url: button.web_app.url });
      } else menus.delete(chat);
    }
  }

  const answers: Record<string, (url: URL, body: string) => unknown> = {
    "/state": (url) => {
      const { id } = personOf(url);
      return {
        people: PEOPLE,
        menu: menus.get(id) ??
          menus.get(0) ?? { text: "Do‘kon", url: `${shop}/` },
        keyboard: keyboards.get(id) ?? [],
        messages: messages.filter(({ chat }) => chat === id),
        note: notes.at(-1) ?? null,
        notes: notes.length,
        mode,
        modes: Object.keys(REACTIONS),
      };
    },
    "/mode": (_url, body) => {
      mode = body;
    },
    "/say": (url, body) => {
      const reply = Number(url.searchParams.get("reply")) || undefined;
      const shown = { html: escape(body) };
      return write(personOf(url), { text: body }, shown, reply);
    },
    /** Somewhere in Tashkent, another place each time. */
    "/location": (url) => {
      const near = (middle: number) => middle + (Math.random() - 0.5) / 20;
      const { location } = locationOf(near(41.3111), near(69.2797));
      const map = mapOf(location.latitude, location.longitude);
      return write(personOf(url), { location }, { map });
    },
    "/photo": async (url) => {
      const from = personOf(url);
      if (url.searchParams.has("pdf")) {
        const id = `pdf-${files.size + 1}`;
        files.set(id, samplePdf(id));
        await write(from, documentOf(id), {
          picture: `/file?id=${id}`,
          isPdf: true,
        });
        return;
      }
      const album = url.searchParams.has("album")
        ? { media_group_id: String(Date.now()) }
        : {};
      const count = "media_group_id" in album ? 3 : 1;
      const again = url.searchParams.has("again");
      await Promise.all(
        Array.from({ length: count }, async () => {
          const photo = await newPhoto(again);
          const fileId = photo.photo[1]?.file_id ?? "";
          const picture = `/file?id=${fileId}`;
          await write(from, { ...photo, ...album }, { picture });
        }),
      );
    },
    "/press": async (url, data) => {
      const from = personOf(url);
      const message = messages.find(
        ({ id, chat }) =>
          id === Number(url.searchParams.get("id")) &&
          chat === Number(url.searchParams.get("chat")),
      );
      if (!message) return;
      const original = messages.find(
        ({ id, chat }) => id === message.replyTo && chat === message.chat,
      );
      const update = pressUpdate(
        from,
        data,
        botMessage(message.chat, message.id, {
          ...message.content,
          ...(original && {
            reply_to_message: {
              ...botMessage(message.chat, original.id, original.content),
              from,
            },
          }),
        }),
      );
      queries.set(update.callback_query.id, from.first_name);
      await sendUpdate(update);
    },
    "/allow": (url) => {
      const from = personOf(url);
      from.allows_write_to_pm = true;
      return sendUpdate(
        messageUpdate(from, undefined, {
          write_access_allowed: { from_request: true },
        }),
      );
    },
    "/clear": () => {
      messages = [];
      queries = new Map();
    },
    "/launch": (url) => {
      const hoursOld = Number(url.searchParams.get("old") ?? 0);
      const signedAt = new Date(Date.now() - hoursOld * 3_600_000);
      const hash = new URLSearchParams({
        tgWebAppData: signInitData(FAKE_TOKEN, personOf(url), { signedAt }),
        tgWebAppVersion: "8.0",
        tgWebAppPlatform: "weba",
        tgWebAppThemeParams: "{}",
      });
      return { url: `${url.searchParams.get("url") ?? `${shop}/`}#${hash}` };
    },
  };

  await startFakeApi({
    port,
    react: ({ method }) =>
      isSending(method) ? (REACTIONS[mode] ?? null) : null,
    onCall,
    file: (id) => files.get(id) ?? null,
    page: async (url, body) => {
      if (url.pathname === "/") return { type: "text/html", body: PAGE };
      if (url.pathname === "/file") {
        const data = files.get(url.searchParams.get("id") ?? "");
        const isPdf = data?.subarray(0, 4).toString() === "%PDF";
        const type = isPdf ? "application/pdf" : "image/jpeg";
        return data ? { type, body: data } : null;
      }
      const answer = answers[url.pathname];
      if (!answer) return null;
      const result = (await answer(url, body)) ?? {};
      return { type: "application/json", body: JSON.stringify(result) };
    },
  });
  console.log(`Soxta Telegram: http://localhost:${port}

Sayt uchun o'zgaruvchilar (.env ga yozilmaydi):
  TELEGRAM_BOT_TOKEN=${FAKE_TOKEN}
  TELEGRAM_API_ROOT=http://127.0.0.1:${port}
  APP_URL=${shop}
`);
}

const PAGE = String.raw`<!doctype html><html lang="uz"><meta charset="utf-8">
<title>Soxta Telegram</title>
<style>
body{margin:0;display:grid;grid-template-columns:1fr 400px;height:100vh;font:15px system-ui}
#chats{flex:1;overflow:auto;padding:12px;background:#dfe7d8}
#chats>div{margin:0 0 10px;padding:10px;background:#fff;border-radius:10px;max-width:420px;white-space:pre-wrap;overflow-wrap:anywhere}
#chats>.mine{margin-left:auto;background:#e3fbd0}
#chats img{display:block;max-width:100%;max-height:320px;border-radius:8px}
#chats .row{display:flex;gap:4px;margin-top:4px}#chats .row button{flex:1}
form,.top{display:flex;flex-wrap:wrap;gap:6px;padding:8px}input{flex:1}
aside{display:flex;flex-direction:column;border-left:1px solid #ccc}
iframe{flex:1;border:0}main{display:flex;flex-direction:column;min-height:0}
#alert{padding:8px;background:#fff3c4}
</style>
<main><div class="top"><select id="who" aria-label="Kim"></select><select id="mode" aria-label="Telegram holati"></select>
<button id="menu"></button><button id="clear">Tozalash</button></div>
<div id="chats"></div><div id="alert" role="status" hidden></div>
<form><span id="reply" hidden></span><input name="text" placeholder="/start"><button>Botga</button>
<button type="button" data-send="">Rasm</button><button type="button" data-send="again">O‘sha rasm</button>
<button type="button" data-send="pdf">PDF</button><button type="button" data-send="album">Albom</button>
<button type="button" id="place">📍 Joylashuv</button><span id="keys"></span></form></main>
<aside><div class="top"><button id="back" hidden>&larr; Orqaga</button><button id="open">Do‘kon</button>
<button id="old">Eskirgan kirish bilan</button><button id="close">Yopish</button><span id="note"></span></div><iframe id="app"></iframe></aside>
<script>
const $ = (id) => document.getElementById(id), app = $("app");
let as = sessionStorage.getItem("as") || "", menu = null, replyTo = 0, notes = 0;
const post = (path, body) =>
  fetch(path + (path.includes("?") ? "&" : "?") + "as=" + as, { method: "POST", body });
const tell = (eventType, eventData = {}) =>
  app.contentWindow.postMessage(JSON.stringify({ eventType, eventData }), "*");
async function open(url, old = 0) {
  const query = new URLSearchParams({ as, old, ...(url && { url }) });
  const launch = await (await fetch("/launch?" + query)).json();
  app.src = "about:blank";
  $("back").hidden = true;
  $("note").textContent = "";
  setTimeout(() => (app.src = launch.url), 100);
}
function answerTo(id) {
  replyTo = id;
  $("reply").hidden = !id;
  $("reply").textContent = id ? "↩ " + id : "";
}
$("open").onclick = () => open();
$("menu").onclick = () => open(menu.url);
$("old").onclick = () => open("", 25);
$("close").onclick = () => { app.src = "about:blank"; $("back").hidden = true; };
$("back").onclick = () => tell("back_button_pressed");
$("clear").onclick = () => post("/clear");
$("mode").onchange = (event) => post("/mode", event.target.value);
$("who").onchange = (event) => {
  as = event.target.value;
  sessionStorage.setItem("as", as);
  answerTo(0);
  $("close").click();
};
for (const button of document.querySelectorAll("[data-send]"))
  button.onclick = () => post("/photo?" + button.dataset.send);
document.forms[0].onsubmit = async (event) => {
  event.preventDefault();
  const text = event.target.text.value || "/start";
  event.target.text.value = "";
  const query = "reply=" + replyTo;
  answerTo(0);
  await post("/say?" + query, text);
};
const sendPlace = () => post("/location");
$("place").onclick = sendPlace;
addEventListener("message", ({ source, data }) => {
  if (source !== app.contentWindow || typeof data !== "string") return;
  const { eventType, eventData } = JSON.parse(data);
  console.log(eventType, eventData);
  if (eventType === "web_app_setup_back_button") $("back").hidden = !eventData.is_visible;
  if (eventType === "web_app_setup_closing_behavior")
    $("note").textContent = eventData.need_confirmation ? "Yopishda so‘raladi" : "";
  if (eventType === "web_app_close") $("close").click();
  if (eventType === "web_app_open_link") window.open(eventData.url);
  if (eventType === "web_app_open_tg_link") {
    const start = new URL(eventData.path_full, "https://t.me").searchParams.get("start");
    post("/say", ("/start " + (start || "")).trim());
  }
  if (eventType === "web_app_request_write_access") {
    const allowed = confirm("Bot sizga yozishiga ruxsat berasizmi?");
    if (allowed) post("/allow");
    tell("write_access_requested", { status: allowed ? "allowed" : "cancelled" });
  }
});
function press(button, { id, chat }) {
  if (button.web_app) open(button.web_app.url);
  else if (button.url) window.open(button.url);
  else if (button.copy_text) navigator.clipboard.writeText(button.copy_text.text);
  else post("/press?id=" + id + "&chat=" + chat, button.callback_data);
}
function show(message) {
  const box = document.createElement("div");
  box.className = message.from ? "mine" : "";
  box.innerHTML = "<small>" + (message.from || "Bot") + "</small>\n";
  if (message.picture) {
    const file = document.createElement(message.isPdf ? "a" : "img");
    file[message.isPdf ? "href" : "src"] = message.picture;
    if (message.isPdf) file.textContent = "PDF", file.target = "_blank";
    box.append(file);
  }
  if (message.map) {
    const map = document.createElement("a");
    map.href = message.map;
    map.target = "_blank";
    map.textContent = "📍 Xaritadagi nuqta";
    box.append(map);
  }
  const text = document.createElement("div");
  text.innerHTML = message.html;
  box.append(text);
  for (const buttons of message.buttons) {
    const row = document.createElement("div");
    row.className = "row";
    for (const button of buttons) {
      const element = document.createElement("button");
      element.textContent = button.text;
      element.onclick = () => press(button, message);
      row.append(element);
    }
    box.append(row);
  }
  if (!message.from) {
    const reply = document.createElement("button");
    reply.textContent = "↩ Javob";
    reply.onclick = () => { answerTo(message.id); document.forms[0].text.focus(); };
    box.firstChild.append(" ", reply);
  }
  return box;
}
let shown = "";
setInterval(async () => {
  const text = await (await fetch("/state?as=" + as)).text();
  if (text === shown) return;
  shown = text;
  const state = JSON.parse(text);
  as ||= String(state.people[0].id);
  menu = state.menu;
  $("menu").textContent = "☰ " + menu.text;
  $("who").replaceChildren(...state.people.map(({ id, first_name }) =>
    new Option(first_name, id, false, String(id) === as)));
  $("mode").replaceChildren(...state.modes.map((name) => new Option(name, name, false, name === state.mode)));
  $("keys").replaceChildren(...state.keyboard.flat().map((key) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "⌨ " + key.text;
    button.onclick = key.request_location ? sendPlace : () => post("/say", key.text);
    return button;
  }));
  $("chats").replaceChildren(...state.messages.map(show));
  $("chats").scrollTop = 1e9;
  if (state.notes > notes && state.note) {
    $("alert").hidden = false;
    $("alert").textContent = state.note.to + ": " + state.note.text;
  }
  notes = state.notes;
}, 700);
</script></html>`;

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
