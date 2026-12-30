import { telegramLaunch } from "./launch";

/** The parts of https://core.telegram.org/bots/webapps that are used here. */
export type WebApp = {
  isVersionAtLeast(version: string): boolean;
  ready(): void;
  expand(): void;
  setHeaderColor(color: string): void;
  setBackgroundColor(color: string): void;
  setBottomBarColor(color: string): void;
  disableVerticalSwipes(): void;
  enableClosingConfirmation(): void;
  disableClosingConfirmation(): void;
  requestWriteAccess(callback: (allowed: boolean) => void): void;
  openLink(url: string): void;
  openTelegramLink(url: string): void;
  showConfirm(message: string, callback: (yes: boolean) => void): void;
  BackButton: {
    show(): void;
    hide(): void;
    onClick(callback: () => void): void;
    offClick(callback: () => void): void;
  };
  /** Since Bot API 8.0. */
  LocationManager?: {
    isInited: boolean;
    isLocationAvailable: boolean;
    isAccessRequested: boolean;
    isAccessGranted: boolean;
    init(callback: () => void): void;
    /** Null when the location was not given. */
    getLocation(
      callback: (data: { latitude: number; longitude: number } | null) => void,
    ): void;
    /** Only in answer to a tap. */
    openSettings(): void;
  };
};

const SCRIPT = "https://telegram.org/js/telegram-web-app.js";

const getApp = () =>
  (window as { Telegram?: { WebApp?: WebApp } }).Telegram?.WebApp;

let loading: Promise<WebApp> | undefined;

function load(): Promise<WebApp> {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT;
    script.onload = () => {
      const app = getApp();
      if (app) resolve(app);
      else reject(new Error("No Telegram.WebApp"));
    };
    script.onerror = () => reject(new Error("The script did not load"));
    document.head.append(script);
  });
}

/**
 * Runs `use` once Telegram's script is there; never outside of Telegram. When
 * the script does not load, the shop and ordering still work without it.
 */
export function withWebApp(use: (app: WebApp) => void): void {
  if (!telegramLaunch) return;
  loading ??= load();
  loading.then(use).catch(() => {});
}

const ASKED = "padarka.telegram.asked.v1";
let asked = false;

/** Asks once whether the bot may write, if it may not yet. */
export function askToWrite(): void {
  if (!telegramLaunch || telegramLaunch.canWrite || asked) return;
  try {
    if (sessionStorage.getItem(ASKED)) return;
    sessionStorage.setItem(ASKED, "1");
  } catch {
    // Storage can be blocked; `asked` then lasts until a reload.
  }
  asked = true;
  withWebApp((app) => {
    // The bot learns about a yes from Telegram and sends what is waiting.
    if (app.isVersionAtLeast("6.9")) app.requestWriteAccess(() => {});
  });
}
