"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { telegramLaunch } from "@/components/telegram/launch";
import { useInTelegram } from "@/components/telegram/telegram-app";
import { messages } from "@/messages";
import type { ApiError } from "./api";
import { signInWithTelegram } from "./telegram-sign-in";
import { Wait } from "./wait";

const text = messages.telegram.panel;

/** The first page of the panel inside Telegram: signs in and goes on. */
export function TelegramLogin() {
  const inTelegram = useInTelegram();
  const [round, setRound] = useState(0);
  const [failure, setFailure] = useState<ApiError | null>(null);
  const started = useRef(-1);

  useEffect(() => {
    if (!telegramLaunch || started.current === round) return;
    started.current = round;
    void signInWithTelegram(telegramLaunch).then((error) => {
      if (error) setFailure(error);
      // A full load, so that nothing of an earlier session stays in memory.
      else window.location.replace("/admin/tolovlar");
    });
  }, [round]);

  if (!inTelegram) {
    return (
      <>
        <h1 className="heading">{text.outsideTitle}</h1>
        <p>{text.outsideText}</p>
        <Link href="/admin/kirish" className="btn btn-wide">
          {text.toLogin}
        </Link>
      </>
    );
  }
  if (!failure) {
    return (
      <>
        <h1 className="heading">{text.title}</h1>
        <p role="status">{text.checking}</p>
        <Wait />
      </>
    );
  }
  if (failure.code === "not_an_admin") {
    return (
      <div className="empty" role="alert">
        <h1 className="heading">{text.refusedTitle}</h1>
        <p>{failure.message}</p>
        <Link href="/" className="btn">
          {text.toShop}
        </Link>
      </div>
    );
  }
  const canRetry =
    failure.code !== "telegram_login_failed" &&
    failure.code !== "cookie_refused";
  return (
    <div className="empty" role="alert">
      <h1 className="heading">{text.failedTitle}</h1>
      <p>
        {failure.code === "telegram_login_failed"
          ? text.expired
          : failure.message}
      </p>
      {canRetry && (
        <button
          type="button"
          className="btn"
          onClick={() => {
            setFailure(null);
            setRound((value) => value + 1);
          }}
        >
          {messages.common.retry}
        </button>
      )}
    </div>
  );
}

/** The password form is for browsers; Telegram knows the admin by itself. */
export function ToTelegramLogin() {
  useEffect(() => {
    if (telegramLaunch) window.location.replace("/admin/telegram");
  }, []);
  return null;
}
