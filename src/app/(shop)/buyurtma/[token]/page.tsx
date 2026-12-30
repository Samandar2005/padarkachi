import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { fullDay } from "@/components/order/order-logic";
import { CopyLink, FollowStatus } from "@/components/order/order-live";
import styles from "@/components/order/order.module.css";
import { getDb } from "@/db/client";
import { formatPrice } from "@/lib/format";
import { typo } from "@/lib/text";
import { messages } from "@/messages";
import { getPublicOrder, type OrderStatus } from "@/server/orders";
import { shopClock } from "@/server/pickup";
import { getShopInfo } from "@/server/shop";
import { botLink } from "@/server/telegram";
import { startPayload } from "@/server/telegram-customers";

const text = messages.cart.order;

// The address is the key to the order, so no other site may learn it.
export const metadata: Metadata = {
  title: text.meta,
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

type Params = PageProps<"/buyurtma/[token]">["params"];

export default function OrderPage({ params }: PageProps<"/buyurtma/[token]">) {
  return (
    <div className="page inner">
      <Suspense
        fallback={
          <div aria-busy="true">
            <span className="sr-only">{messages.common.loading}</span>
            <div className={`wait ${styles.titleWait}`} />
            <div className={styles.order}>
              <div className={`wait ${styles.orderWait}`} />
              <div className={`wait ${styles.orderWait}`} />
            </div>
          </div>
        }
      >
        <Order params={params} />
      </Suspense>
    </div>
  );
}

async function Order({ params }: { params: Params }) {
  await connection();
  const { token } = await params;
  const [order, { timezone }] = await Promise.all([
    getPublicOrder(getDb(), token),
    getShopInfo(getDb()),
  ]);
  if (!order) notFound();

  const { status, shop } = order;
  const pickup = shopClock(order.pickupAt, timezone);
  const pickupDay = fullDay({ date: pickup.date, weekday: pickup.day });

  return (
    <>
      {status !== "picked_up" && status !== "cancelled" && (
        <FollowStatus
          token={token}
          status={status}
          telegram={order.telegram}
        />
      )}
      <h1 className="title">{text.number(order.orderNumber)}</h1>
      <div className={styles.order}>
        <div className={styles.stack}>
          <div className={styles.state} role="status">
            <span className="muted">{text.statusLabel}:</span>
            <span className={`status status-${status}`}>
              {text.status[status]}
            </span>
          </div>
          {status === "cancelled" ? (
            <div className="note note-bad">
              <b>{text.cancelledTitle}</b>
              <p>{text.cancelledText}</p>
            </div>
          ) : (
            <StatusPath status={status} />
          )}
          {status !== "cancelled" && status !== "picked_up" && (
            <TelegramLine token={token} connected={order.telegram} />
          )}
          <dl className={styles.facts}>
            <div>
              <dt className="muted">{text.pickup}</dt>
              <dd className="lead">{text.pickupAt(pickupDay, pickup.time)}</dd>
            </div>
            <div>
              <dt className="muted">{text.phone}</dt>
              <dd>
                {shop.phone ? (
                  <a
                    className={`link ${styles.phone}`}
                    href={`tel:${shop.phone.replace(/[^+\d]/g, "")}`}
                  >
                    {shop.phone}
                  </a>
                ) : (
                  messages.shop.unknown
                )}
              </dd>
            </div>
          </dl>
        </div>
        <div className={styles.stack}>
          <section>
            <h2 className="heading">{text.items}</h2>
            <ul>
              {order.items.map((item, index) => (
                <li key={index} className={styles.item}>
                  <div>
                    <b>{typo(item.productName)}</b>
                    <p className="small muted">
                      {typo(item.variantLabel)},{" "}
                      {messages.cart.each(
                        item.quantity,
                        formatPrice(item.unitPrice),
                      )}
                    </p>
                  </div>
                  <span className="price">
                    {formatPrice(item.unitPrice * item.quantity)}
                  </span>
                </li>
              ))}
            </ul>
            <div className="total">
              <span>{messages.cart.total}</span>
              <span className="sum">{formatPrice(order.total)}</span>
            </div>
            {status !== "cancelled" && status !== "picked_up" && (
              <p className="muted">{text.payment}</p>
            )}
          </section>
          <div className="note">
            <b>{text.saveTitle}</b>
            <p>{text.saveText}</p>
            <div className={styles.actions}>
              <CopyLink />
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

/** Where messages about the order go, or how to get them. */
function TelegramLine({
  token,
  connected,
}: {
  token: string;
  connected: boolean;
}) {
  const link = botLink();
  if (!link) return null;
  if (connected) return <p className="muted">{messages.telegram.order.connected}</p>;
  return (
    <div>
      <a
        href={`${link}?start=${startPayload(token)}`}
        target="_blank"
        rel="noreferrer"
        className="btn btn-quiet btn-small"
      >
        {messages.telegram.order.connect}
      </a>
    </div>
  );
}

const STEPS = ["new", "confirmed", "ready", "picked_up"] as const;

function StatusPath({ status }: { status: Exclude<OrderStatus, "cancelled"> }) {
  const current = STEPS.indexOf(status);
  return (
    <ol className="path" aria-label={text.path}>
      {STEPS.map((step, index) => {
        const isCurrent = index === current;
        const isDone = index < current || status === "picked_up";
        return (
          <li
            key={step}
            className={isDone ? "done" : undefined}
            aria-current={isCurrent ? "step" : undefined}
          >
            <b>
              {text.status[step]}
              {isDone && <span className="sr-only">, {text.done}</span>}
            </b>
            {isCurrent && text.hint[step]}
          </li>
        );
      })}
    </ol>
  );
}
