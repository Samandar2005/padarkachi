"use client";

import { useRef, useState } from "react";
import { showToast } from "@/components/shop/toaster";
import { telegramLaunch } from "@/components/telegram/launch";
import { useInTelegram } from "@/components/telegram/telegram-app";
import { messages } from "@/messages";
import { signInWithTelegram } from "./telegram-sign-in";

const text = messages.telegram.panel;

/** Renews an ended session next to the page, so that no input is lost. */
export function SignInAgain({ onDone }: { onDone?: () => void }) {
  const inTelegram = useInTelegram();
  const [sending, setSending] = useState(false);
  const busy = useRef(false);

  async function signIn() {
    if (busy.current || !telegramLaunch) return;
    busy.current = true;
    setSending(true);
    const error = await signInWithTelegram(telegramLaunch);
    busy.current = false;
    setSending(false);
    if (!error) onDone?.();
    showToast(
      !error
        ? text.signedIn
        : error.code === "telegram_login_failed"
          ? text.expired
          : error.message,
    );
  }

  return inTelegram ? (
    <button
      type="button"
      className="btn btn-line btn-small"
      aria-busy={sending}
      onClick={() => void signIn()}
    >
      {text.signIn}
    </button>
  ) : (
    <a className="link" href="/admin/kirish" target="_blank">
      {messages.admin.signInLink}
    </a>
  );
}
