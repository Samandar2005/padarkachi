// How this page was opened. Telegram puts the signed data of the customer into
// the address of the first page, after the #. The first link removes it, so it
// is read as soon as this module loads and kept for reloads of the tab.

const KEY = "padarka.telegram.v1";
/** Where Telegram's script looks when the address has lost its data. */
const SCRIPT_KEY = "__telegram__initParams";

export type Launch = {
  /** Passed to the server unread; only the server can tell if it is genuine. */
  initData: string;
  /** Good enough to tell accounts apart on this device, never to trust. */
  userId: number;
  /** The bot may already write to this person. */
  canWrite: boolean;
};

/** Null for an address without launch data or without a person in it. */
export function parseLaunch(hash: string): Launch | null {
  // The last one counts, as in Telegram's own script: Telegram adds its data at
  // the end, and an earlier one can only come from whoever made the link.
  const initData = new URLSearchParams(hash.replace(/^#/, ""))
    .getAll("tgWebAppData")
    .at(-1);
  return initData ? readInitData(initData) : null;
}

export function readInitData(initData: string): Launch | null {
  try {
    const user = JSON.parse(
      new URLSearchParams(initData).get("user") ?? "",
    ) as { id?: unknown; allows_write_to_pm?: unknown } | null;
    return typeof user?.id === "number"
      ? {
          // A header takes ASCII only. The server decodes it to the same text.
          initData: initData.replace(/[^\x20-\x7e]+/gu, encodeURIComponent),
          userId: user.id,
          canWrite: user.allows_write_to_pm === true,
        }
      : null;
  } catch {
    return null;
  }
}

/**
 * Anyone can make a link with their own launch data in it. In an ordinary
 * browser it must have no effect, or the visitor's order would go to the
 * account of whoever sent the link.
 */
function isInsideTelegram(): boolean | "moved" {
  const { external } = window as { external?: object };
  if ("TelegramWebviewProxy" in window) return true;
  if (external && "notify" in external) return true;
  if (window.parent === window) return false;
  // Telegram Web shows the shop in a frame.
  const outer = location.ancestorOrigins?.[0] ?? document.referrer;
  if (!URL.canParse(outer)) return true;
  // Browsers without `ancestorOrigins` name our own page after a full load.
  if (new URL(outer).origin === location.origin) return "moved";
  return /^(?:(?:.+\.)?telegram\.org|localhost|127\.0\.0\.1)$/.test(
    new URL(outer).hostname,
  );
}

function detect(): Launch | null {
  const inside = typeof window !== "undefined" && isInsideTelegram();
  if (!inside) return null;
  const { hash } = window.location;
  // Then only what an earlier page of this visit has accepted counts.
  const launch = inside === "moved" ? null : parseLaunch(hash);
  try {
    if (!launch) return readInitData(sessionStorage.getItem(KEY) ?? "");
    sessionStorage.setItem(KEY, launch.initData);
    // On a slow network a link can be followed before the script has loaded.
    const params = Object.fromEntries(new URLSearchParams(hash.slice(1)));
    sessionStorage.setItem(SCRIPT_KEY, JSON.stringify(params));
  } catch {
    // Storage can be blocked; then a reload forgets it.
  }
  return launch;
}

/** Null outside of Telegram, and always null on the server. */
export const telegramLaunch: Launch | null = detect();
