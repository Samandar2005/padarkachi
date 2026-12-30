"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { copyText } from "@/components/shop/copy-button";
import { showToast } from "@/components/shop/toaster";
import { messages } from "@/messages";
import { followKey, followPause, type Followed } from "./order-logic";

const TIMEOUT = 15_000;

/**
 * Follows the order while the tab is visible. The API is asked first and the
 * page refreshed only after a change: a refresh that fails, for example without
 * a network, would replace the page with the browser's own error page.
 */
export function FollowOrder({
  token,
  order: { status, payment },
  shown,
}: {
  token: string;
  order: Pick<Followed, "status" | "payment">;
  /** `followKey` of what the page shows now. */
  shown: string;
}) {
  const router = useRouter();

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let askedAt = Date.now();
    let failures = 0;
    let asking = false;
    let stopped = false;

    /** One timer at most; coming back after a longer time asks at once. */
    function plan() {
      clearTimeout(timer);
      const pause = followPause({ status, payment }, failures);
      if (stopped || asking || pause === null) return;
      if (document.visibilityState !== "visible") return;
      timer = setTimeout(ask, Math.max(0, askedAt + pause - Date.now()));
    }

    async function ask() {
      asking = true;
      try {
        const response = await fetch(`/api/orders/${token}`, {
          cache: "no-store",
          signal: AbortSignal.timeout(TIMEOUT),
        });
        if (!response.ok) throw new Error(`Status ${response.status}`);
        const order = (await response.json()) as Followed;
        failures = 0;
        if (!stopped && followKey(order) !== shown) router.refresh();
      } catch {
        failures++;
      }
      askedAt = Date.now();
      asking = false;
      plan();
    }

    function onOnline() {
      failures = 0;
      plan();
    }

    plan();
    document.addEventListener("visibilitychange", plan);
    window.addEventListener("online", onOnline);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", plan);
      window.removeEventListener("online", onOnline);
    };
  }, [payment, router, shown, status, token]);

  return null;
}

export function CopyLink() {
  const text = messages.cart.order;

  async function copy() {
    const { origin, pathname } = window.location;
    showToast(
      (await copyText(origin + pathname)) ? text.copied : text.copyFailed,
    );
  }

  return (
    <button type="button" className="btn btn-line btn-small" onClick={copy}>
      {text.copy}
    </button>
  );
}
