/**
 * A stand-in for Telegram on this computer, for trying the bot, the messages
 * and the Mini App without a real bot. The tests use its parts as well.
 *
 *   1. npx tsx scripts/fake-telegram.ts
 *      It prints the variables for the next step and every call it receives.
 *   2. In another terminal, with those variables set (not in `.env`), run
 *      `npm run dev -- --port 3100` or `npm run build` and
 *      `npm start -- --port 3100`.
 *   3. Open http://localhost:3190: chats on the left, the shop on the right,
 *      in a frame, as in Telegram Web. "Do‘kon" opens it with signed data.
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
export const FAKE_GROUP = -1009999;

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

type Failure = {
  error_code: number;
  description: string;
  parameters?: { retry_after?: number; migrate_to_chat_id?: number };
};

/** `drop` closes the connection without an answer; null means success. */
export type Reaction = Failure | "drop" | null;

const BOT = {
  id: 1000000001,
  is_bot: true,
  first_name: "PADARKA UZ",
  username: "padarka_fake_bot",
};

function success({ method, payload }: Call, id: number): unknown {
  switch (method) {
    case "getMe":
      return BOT;
    case "getChatMember":
      return { status: "member", user: BOT };
    case "sendMessage":
      return {
        message_id: id,
        date: Math.floor(Date.now() / 1000),
        chat: { id: payload.chat_id },
        text: payload.text,
      };
    default:
      return true;
  }
}

async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

type Page = (
  path: URL,
  body: string,
) => Promise<{ type: string; body: string } | null>;

/** Answers every method with success, unless `react` says otherwise. */
export async function startFakeApi({
  port = 0,
  react = () => null,
  onCall = () => {},
  page,
}: {
  port?: number;
  react?: (call: Call) => Reaction;
  onCall?: (call: Call) => void;
  page?: Page;
} = {}) {
  const calls: Call[] = [];
  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const body = await readBody(request);
    const method = /^\/bot[^/]+\/(\w+)$/.exec(url.pathname)?.[1];
    if (!method) {
      const found = await page?.(url, body);
      response
        .writeHead(found ? 200 : 404, {
          "Content-Type": found?.type ?? "text/plain",
        })
        .end(found?.body);
      return;
    }

    const payload = body ? (JSON.parse(body) as Call["payload"]) : {};
    const call = { method, payload };
    calls.push(call);
    onCall(call);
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
            : { ok: true, result: success(call, calls.length) },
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
    /** Bodies of the messages sent so far. */
    sent: () =>
      calls
        .filter(({ method }) => method === "sendMessage")
        .map(({ payload }) => payload),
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
export function textUpdate(from: FakeUser, text: string, group?: number) {
  const command = /^\/\w+(?:@\w+)?/.exec(text)?.[0];
  return messageUpdate(from, group, {
    text,
    ...(command && {
      entities: [{ type: "bot_command", offset: 0, length: command.length }],
    }),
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

async function main() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Bu skript faqat sinov uchun.");
  }
  const port = Number(process.argv[2] ?? 3190);
  const shop = new URL(process.argv[3] ?? "http://localhost:3100").origin;
  const user: FakeUser = {
    id: 777000111,
    first_name: "Aziza",
    last_name: "Karimova",
    username: "aziza_sinov",
  };
  const chats: { chat: unknown; text: unknown; buttons: unknown }[] = [];
  let mode = "ishlaydi";

  async function sendUpdate(update: object) {
    const response = await fetch(`${shop}/api/telegram/webhook`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Telegram-Bot-Api-Secret-Token": webhookSecret({
          token: FAKE_TOKEN,
          adminChatId: null,
          appUrl: null,
          apiRoot: undefined,
        }),
      },
      body: JSON.stringify(update),
    });
    console.log(`-> webhook: ${response.status}`);
  }

  const answers: Record<string, (url: URL, body: string) => unknown> = {
    "/state": () => ({ chats, mode, modes: Object.keys(REACTIONS) }),
    "/mode": (_url, body) => {
      mode = body;
    },
    "/say": async (url, body) => {
      const group = url.searchParams.has("group") ? FAKE_GROUP : undefined;
      chats.push({ chat: group ?? user.id, text: `<i>${body}</i>`, buttons: [] });
      await sendUpdate(textUpdate(user, body, group));
    },
    "/allow": () => {
      user.allows_write_to_pm = true;
      return sendUpdate(
        messageUpdate(user, undefined, {
          write_access_allowed: { from_request: true },
        }),
      );
    },
    "/launch": (url) => {
      const hoursOld = Number(url.searchParams.get("old") ?? 0);
      const signedAt = new Date(Date.now() - hoursOld * 3_600_000);
      const hash = new URLSearchParams({
        tgWebAppData: signInitData(FAKE_TOKEN, user, { signedAt }),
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
      method === "sendMessage" ? (REACTIONS[mode] ?? null) : null,
    onCall: ({ method, payload }) => {
      console.log(`<- ${method}`, JSON.stringify(payload));
      if (method !== "sendMessage" || REACTIONS[mode]) return;
      const markup = payload.reply_markup as
        | { inline_keyboard?: object[][] }
        | undefined;
      chats.push({
        chat: payload.chat_id,
        text: payload.text,
        buttons: markup?.inline_keyboard?.flat() ?? [],
      });
    },
    page: async (url, body) => {
      if (url.pathname === "/") return { type: "text/html", body: PAGE };
      const answer = answers[url.pathname];
      if (!answer) return null;
      const result = (await answer(url, body)) ?? {};
      return { type: "application/json", body: JSON.stringify(result) };
    },
  });
  console.log(`Soxta Telegram: http://localhost:${port}

Sayt uchun o'zgaruvchilar (.env ga yozilmaydi):
  TELEGRAM_BOT_TOKEN=${FAKE_TOKEN}
  TELEGRAM_ADMIN_CHAT_ID=${FAKE_GROUP}
  TELEGRAM_API_ROOT=http://127.0.0.1:${port}
  APP_URL=${shop}
`);
}

const PAGE = String.raw`<!doctype html><html lang="uz"><meta charset="utf-8">
<title>Soxta Telegram</title>
<style>
body{margin:0;display:grid;grid-template-columns:1fr 400px;height:100vh;font:15px system-ui}
#chats{overflow:auto;padding:12px;white-space:pre-wrap}
#chats div{margin:0 0 10px;padding:10px;border:1px solid #ccc;border-radius:10px;max-width:460px}
form,#top{display:flex;gap:6px;padding:8px}input{flex:1}
aside{display:flex;flex-direction:column;border-left:1px solid #ccc}
iframe{flex:1;border:0}main{display:flex;flex-direction:column;min-height:0}#chats{flex:1}
</style>
<main><div id="top"><select id="mode"></select></div><div id="chats"></div>
<form><input name="text" placeholder="/start"><button>Botga</button><button name="group">Guruhga</button></form></main>
<aside><div id="top"><button id="back" hidden>&larr; Orqaga</button><button id="open">Do‘kon</button>
<button id="old">Eskirgan kirish bilan</button><button id="close">Yopish</button><span id="note"></span></div><iframe id="app"></iframe></aside>
<script>
const $ = (id) => document.getElementById(id), app = $("app");
const post = (path, body) => fetch(path, { method: "POST", body });
const tell = (eventType, eventData = {}) =>
  app.contentWindow.postMessage(JSON.stringify({ eventType, eventData }), "*");
async function open(url, old = 0) {
  const query = new URLSearchParams({ old, ...(url && { url }) });
  const launch = await (await fetch("/launch?" + query)).json();
  app.src = "about:blank";
  $("back").hidden = true;
  $("note").textContent = "";
  setTimeout(() => (app.src = launch.url), 100);
}
$("open").onclick = () => open();
$("old").onclick = () => open("", 25);
$("close").onclick = () => { app.src = "about:blank"; $("back").hidden = true; };
$("back").onclick = () => tell("back_button_pressed");
$("mode").onchange = (event) => post("/mode", event.target.value);
document.forms[0].onsubmit = async (event) => {
  event.preventDefault();
  const text = event.target.text.value || "/start";
  event.target.text.value = "";
  await post(event.submitter.name ? "/say?group" : "/say", text);
};
addEventListener("message", ({ source, data }) => {
  if (source !== app.contentWindow || typeof data !== "string") return;
  const { eventType, eventData } = JSON.parse(data);
  console.log(eventType, eventData);
  if (eventType === "web_app_setup_back_button") $("back").hidden = !eventData.is_visible;
  if (eventType === "web_app_setup_closing_behavior")
    $("note").textContent = eventData.need_confirmation ? "Yopishda so‘raladi" : "";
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
let shown = "";
setInterval(async () => {
  const text = await (await fetch("/state")).text();
  if (text === shown) return;
  shown = text;
  const { chats, mode, modes } = JSON.parse(text);
  $("mode").replaceChildren(...modes.map((name) => new Option(name, name, false, name === mode)));
  $("chats").replaceChildren(...chats.map(({ chat, text, buttons }) => {
    const box = document.createElement("div");
    box.innerHTML = "<small>" + chat + "</small>\n" + text + "\n";
    for (const { text, url, web_app } of buttons) {
      const button = document.createElement("button");
      button.textContent = text;
      button.onclick = () => (web_app ? open(web_app.url) : window.open(url));
      box.append(button);
    }
    return box;
  }));
  $("chats").scrollTop = 1e9;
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
