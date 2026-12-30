"use client";

import { usePathname, useRouter } from "next/navigation";
import {
  useEffect,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { telegramLaunch } from "./launch";
import { withWebApp, type WebApp } from "./web-app";

/** By then a step back in the history has changed the address. */
const BACK_TIME = 400;

type Props = {
  /** Where going back ends. */
  home?: "/" | "/admin/tolovlar";
  /** A page that has nothing to go back to, besides `home`. */
  alone?: string;
  /** Whose background the window gets. */
  surface?: "night" | "paper";
  /** Goes on with a step back, or asks first when it would lose something. */
  leave?: (go: () => void) => void;
};

const goAtOnce = (go: () => void) => go();

/**
 * Fits the shop, or the admin panel, into Telegram's window. Does nothing in a
 * browser.
 */
export function TelegramApp({
  home = "/",
  alone,
  surface = "night",
  leave = goAtOnce,
}: Props) {
  const router = useRouter();
  const pathname = usePathname();
  /** Pages of this visit, as far as going back is known to lead to them. */
  const trail = useRef<string[]>([]);

  useEffect(() => {
    const pages = trail.current;
    if (pages.at(-1) === pathname) return;
    if (pages.at(-2) === pathname) pages.pop();
    else pages.push(pathname);
  }, [pathname]);

  useEffect(() => {
    withWebApp(({ BackButton }) => {
      if (pathname === home || pathname === alone) BackButton.hide();
      else BackButton.show();
    });
  }, [alone, home, pathname]);

  useEffect(() => {
    function goBack() {
      const menu = document.querySelector<HTMLElement>(":popover-open");
      if (menu) {
        menu.hidePopover();
        return;
      }
      const dialog = document.querySelector<HTMLDialogElement>("dialog[open]");
      if (dialog) {
        dialog.close();
        return;
      }
      leave(goToPrevious);
    }

    function goToPrevious() {
      // Opened from a message, there is no page of ours to go back to.
      if (trail.current.length < 2) {
        router.replace(home);
        return;
      }
      const { href } = window.location;
      router.back();
      // The trail can be longer than the history, which has replaced pages.
      setTimeout(() => {
        if (window.location.href === href) router.replace(home);
      }, BACK_TIME);
    }

    let app: WebApp | undefined;
    let stopped = false;
    withWebApp((loaded) => {
      if (stopped) return;
      app = loaded;
      fitWindow(app, surface);
      app.BackButton.onClick(goBack);
      document.addEventListener("click", openOutside);
    });

    /** Links to other sites must not replace the shop in its small window. */
    function openOutside(event: MouseEvent) {
      if (!app || event.defaultPrevented) return;
      const link = (event.target as Element).closest?.("a");
      // `tel:` is left to the phone.
      if (!link || !/^https?:$/.test(link.protocol)) return;
      if (link.origin === window.location.origin) return;
      event.preventDefault();
      if (link.hostname === "t.me") app.openTelegramLink(link.href);
      else app.openLink(link.href);
    }

    return () => {
      stopped = true;
      app?.BackButton.offClick(goBack);
      document.removeEventListener("click", openOutside);
    };
  }, [home, leave, router, surface]);

  return null;
}

function fitWindow(app: WebApp, surface: string) {
  const background = getComputedStyle(
    document.querySelector(`[data-surface="${surface}"]`) ??
      document.documentElement,
  )
    .getPropertyValue("--bg")
    .trim();
  // Older apps take only the colours of Telegram's own theme here.
  if (app.isVersionAtLeast("6.9")) app.setHeaderColor(background);
  if (app.isVersionAtLeast("6.1")) app.setBackgroundColor(background);
  if (app.isVersionAtLeast("7.10")) app.setBottomBarColor(background);
  // Scrolling the list of the set builder down would otherwise close the shop.
  // The window can still be closed by its header.
  if (app.isVersionAtLeast("7.7")) app.disableVerticalSwipes();
  app.expand();
  app.ready();
}

const never = () => () => {};

/** False on the server and in a browser. */
export const useInTelegram = () =>
  useSyncExternalStore(
    never,
    () => telegramLaunch !== null,
    () => false,
  );

/** For what makes no sense inside Telegram, such as an invitation to it. */
export function OutsideTelegram({ children }: { children: ReactNode }) {
  return !useInTelegram() && children;
}
