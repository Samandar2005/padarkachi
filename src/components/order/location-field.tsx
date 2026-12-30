"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useInTelegram } from "@/components/telegram/telegram-app";
import { messages } from "@/messages";
import type { OrderLocation } from "@/server/admin-types";
import { askLocation, type Located } from "./location";
import { mapUrl } from "./order-logic";
import styles from "./order.module.css";

const text = messages.cart.location;

/** The optional pin next to the written address. */
export function LocationField({
  location,
  onChange,
}: {
  location: OrderLocation | null;
  onChange: (location: OrderLocation | null) => void;
}) {
  const help = useId();
  const inTelegram = useInTelegram();
  const [asking, setAsking] = useState(false);
  const [failure, setFailure] = useState<Extract<Located, { ok: false }>>();
  const button = useRef<HTMLButtonElement>(null);
  // An answer that comes after the form has gone must not bring the pin back.
  const request = useRef(0);

  useEffect(
    () => () => {
      request.current += 1;
      setAsking(false);
    },
    [],
  );

  async function ask() {
    if (asking) return;
    const mine = ++request.current;
    setAsking(true);
    setFailure(undefined);
    const result = await askLocation();
    if (mine !== request.current) return;
    setAsking(false);
    if (result.ok) onChange(result.location);
    else setFailure(result);
  }

  return (
    <div className={styles.location}>
      <p role="status">{location && <b>{text.added}</b>}</p>
      {location && (
        <a
          className={`link ${styles.phone}`}
          href={mapUrl(location)}
          target="_blank"
          rel="noreferrer"
        >
          {text.view}
        </a>
      )}
      <div className={styles.actions}>
        <button
          ref={button}
          type="button"
          className="btn btn-quiet btn-small"
          aria-busy={asking}
          aria-describedby={help}
          onClick={() => void ask()}
        >
          {asking ? text.asking : location ? text.again : text.add}
        </button>
        {location && (
          <button
            type="button"
            className="btn btn-quiet btn-small"
            onClick={() => {
              request.current += 1;
              setAsking(false);
              setFailure(undefined);
              onChange(null);
              button.current?.focus();
            }}
          >
            {text.remove}
          </button>
        )}
      </div>
      <p id={help} className="help">
        {text.help}
      </p>
      <div role="status">
        {failure && (
          <>
            <p className="small">{text.failed}</p>
            <p className="help">
              {failure.openSettings
                ? text.allowSettings
                : inTelegram
                  ? text.allowTelegram
                  : text.allowBrowser}
            </p>
            {failure.openSettings && (
              <div className={styles.actions}>
                <button
                  type="button"
                  className="btn btn-quiet btn-small"
                  onClick={failure.openSettings}
                >
                  {text.openSettings}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
