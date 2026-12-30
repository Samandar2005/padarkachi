"use client";

import { useEffect } from "react";
import { messages } from "@/messages";

let dirtyForm = false;

/** False when there is unsaved work and the person wants to stay with it. */
export function confirmLeave(): boolean {
  return !dirtyForm || window.confirm(messages.admin.unsaved);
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
      const link = (event.target as Element).closest?.("a[href]");
      if (!link || link.getAttribute("target") === "_blank") return;
      if (/^(tel:|#)/.test(link.getAttribute("href") ?? "")) return;
      if (!confirmLeave()) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", onUnload);
    window.addEventListener("click", onClick, true);
    return () => {
      dirtyForm = false;
      window.removeEventListener("beforeunload", onUnload);
      window.removeEventListener("click", onClick, true);
    };
  }, [dirty]);
}
