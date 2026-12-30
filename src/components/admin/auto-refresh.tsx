"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { messages } from "@/messages";
import { SignInAgain } from "./sign-in-again";

const EVERY = 30_000;

/** Brings in new orders and receipts while the tab is being looked at. */
export function AutoRefresh() {
  const router = useRouter();
  const [state, setState] = useState<"ok" | "signed_out" | "offline">("ok");

  useEffect(() => {
    // Asked first: a refresh without a network would replace the page with the
    // browser's own error page, and one without a session with the login.
    async function check() {
      if (document.visibilityState !== "visible") return;
      try {
        const response = await fetch("/api/admin/me", { cache: "no-store" });
        if (response.status === 401) return setState("signed_out");
        if (!response.ok) return setState("offline");
        setState("ok");
        router.refresh();
      } catch {
        setState("offline");
      }
    }
    const timer = setInterval(() => void check(), EVERY);
    const onVisible = () => void check();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [router]);

  if (state === "ok") return null;
  return (
    <div className="note note-bad" role="alert">
      {state === "offline" ? (
        <p>{messages.admin.offline}</p>
      ) : (
        <SignInAgain
          onDone={() => {
            setState("ok");
            router.refresh();
          }}
        />
      )}
    </div>
  );
}
