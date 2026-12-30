"use client";

import { useEffect } from "react";
import { telegramLaunch } from "@/components/telegram/launch";
import { withWebApp } from "@/components/telegram/web-app";
import { messages } from "@/messages";

let dirtyForm = false;

/** False when there is unsaved work and the person wants to stay with it. */
export function confirmLeave(): boolean {
  return !dirtyForm || window.confirm(messages.admin.unsaved);
}

/**
 * The same with an answer that comes later: browsers show no `confirm` in the
 * frame of Telegram Web, and Telegram's own question does not block.
 */
export function askToLeave(go: () => void): void {
  if (!telegramLaunch || !dirtyForm) {
    if (confirmLeave()) go();
    return;
  }
  withWebApp((app) => {
    const answer = (yes: boolean) => {
      if (!yes) return;
      dirtyForm = false;
      go();
    };
    if (app.isVersionAtLeast("6.2")) {
      app.showConfirm(messages.admin.unsaved, answer);
    } else answer(window.confirm(messages.admin.unsaved));
  });
}

/** Asks before a link, a reload or closing the tab throws the input away. */
export function useUnsaved(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    dirtyForm = true;
    const onUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    // On the window and capturing, so that it comes before the router.
    const onClick = (event: MouseEvent) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey) return;
      if (event.shiftKey || event.altKey) return;
      const link = (event.target as Element).closest?.<HTMLElement>("a[href]");
      if (!link || link.getAttribute("target") === "_blank") return;
      if (/^(tel:|#)/.test(link.getAttribute("href") ?? "")) return;
      if (telegramLaunch && dirtyForm) {
        event.preventDefault();
        event.stopPropagation();
        askToLeave(() => link.click());
      } else if (!confirmLeave()) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    if (!telegramLaunch) window.addEventListener("beforeunload", onUnload);
    window.addEventListener("click", onClick, true);
    withWebApp((app) => app.enableClosingConfirmation());
    return () => {
      dirtyForm = false;
      window.removeEventListener("beforeunload", onUnload);
      window.removeEventListener("click", onClick, true);
      withWebApp((app) => app.disableClosingConfirmation());
    };
  }, [dirty]);
}
