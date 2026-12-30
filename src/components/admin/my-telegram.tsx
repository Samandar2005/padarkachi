"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { showToast } from "@/components/shop/toaster";
import { telegramLaunch } from "@/components/telegram/launch";
import { withWebApp } from "@/components/telegram/web-app";
import { messages } from "@/messages";
import type { AdminTelegram, TelegramLink } from "@/server/admin-types";
import styles from "./admin.module.css";
import { callApi, type ApiError } from "./api";
import { AutoRefresh } from "./auto-refresh";
import { Dialog } from "./confirm-dialog";
import { ErrorNote } from "./error-note";

const text = messages.telegram.mine;
const ADDRESS = "/api/admin/telegram/link";

export function MyTelegram({ connected, username }: AdminTelegram) {
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const [sending, setSending] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  const [failure, setFailure] = useState<ApiError | null>(null);
  const [asking, setAsking] = useState(false);
  const busy = useRef(false);

  async function connect() {
    if (busy.current) return;
    busy.current = true;
    setSending(true);
    setFailure(null);
    // Opened within the tap: after the answer the browser would block it.
    const tab = telegramLaunch ? null : window.open("", "_blank");
    if (tab) tab.opener = null;
    const answer = await callApi<TelegramLink>("POST", ADDRESS);
    busy.current = false;
    setSending(false);
    if (!answer.ok) {
      tab?.close();
      setFailure(answer.error);
      return;
    }
    const { url } = answer.data;
    setLink(url);
    if (tab) tab.location.replace(url);
    else withWebApp((app) => app.openTelegramLink(url));
  }

  async function disconnect() {
    if (busy.current || refreshing) return;
    busy.current = true;
    setSending(true);
    setFailure(null);
    const answer = await callApi("DELETE", ADDRESS);
    busy.current = false;
    setSending(false);
    setAsking(false);
    if (!answer.ok) {
      setFailure(answer.error);
      return;
    }
    setLink(null);
    showToast(text.disconnected);
    startRefresh(() => router.refresh());
  }

  return (
    <>
      <p role="status">
        <b>{connected ? text.on(username) : text.off}</b>
      </p>
      {failure && <ErrorNote error={failure} />}
      {connected ? (
        <div>
          <button
            type="button"
            className="btn btn-danger btn-small"
            disabled={sending || refreshing}
            onClick={() => setAsking(true)}
          >
            {text.disconnect}
          </button>
        </div>
      ) : link ? (
        <div className="note">
          {/* Notices that the bot has connected the account. */}
          <AutoRefresh />
          <b>{text.linkTitle}</b>
          <p>{text.linkText}</p>
          <div className={styles.actions}>
            <a
              href={link}
              target="_blank"
              rel="noreferrer"
              className="btn btn-line btn-small"
            >
              {text.open}
            </a>
            <button
              type="button"
              className="btn btn-quiet btn-small"
              aria-busy={sending}
              onClick={() => void connect()}
            >
              {text.again}
            </button>
          </div>
        </div>
      ) : (
        <div>
          <button
            type="button"
            className="btn btn-line"
            aria-busy={sending}
            onClick={() => void connect()}
          >
            {sending ? text.connecting : text.connect}
          </button>
        </div>
      )}
      <Dialog
        open={asking}
        title={text.disconnectTitle}
        onClose={() => setAsking(false)}
      >
        <p>{text.disconnectText}</p>
        <div className={styles.actions}>
          <button
            type="button"
            className="btn btn-line btn-small"
            onClick={() => setAsking(false)}
          >
            {messages.admin.cancel}
          </button>
          <button
            type="button"
            className="btn btn-danger btn-small"
            aria-busy={sending}
            onClick={() => void disconnect()}
          >
            {text.disconnect}
          </button>
        </div>
      </Dialog>
    </>
  );
}
