"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { showToast } from "@/components/shop/toaster";
import { messages } from "@/messages";
import type { OrderStatus } from "@/server/orders";

const EVERY = 30_000;

/**
 * Follows the status and the connection to Telegram while the tab is visible. The API is asked first and the
 * page refreshed only after a change: a refresh that fails, for example without
 * a network, would replace the page with the browser's own error page.
 */
export function FollowStatus({
  token,
  status,
  telegram,
}: {
  token: string;
  status: OrderStatus;
  telegram: boolean;
}) {
  const router = useRouter();

  useEffect(() => {
    let askedAt = Date.now();
    let stopped = false;

    async function ask() {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - askedAt < EVERY) return;
      askedAt = Date.now();
      try {
        const response = await fetch(`/api/orders/${token}`);
        if (!response.ok) return;
        const order = (await response.json()) as {
          status: OrderStatus;
          telegram: boolean;
        };
        if (stopped) return;
        if (order.status !== status || order.telegram !== telegram) {
          router.refresh();
        }
      } catch {
        // The next round asks again.
      }
    }

    const timer = setInterval(ask, EVERY + 100);
    document.addEventListener("visibilitychange", ask);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", ask);
    };
  }, [router, status, telegram, token]);

  return null;
}

export function CopyLink() {
  const text = messages.cart.order;

  async function copy() {
    try {
      await navigator.clipboard.writeText(
        window.location.origin + window.location.pathname,
      );
      showToast(text.copied);
    } catch {
      showToast(text.copyFailed);
    }
  }

  return (
    <button type="button" className="btn btn-line btn-small" onClick={copy}>
      {text.copy}
    </button>
  );
}
