import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import styles from "@/components/admin/admin.module.css";
import { AutoRefresh } from "@/components/admin/auto-refresh";
import { formatPhone, formatWhen, idParam } from "@/components/admin/format";
import { OrderActions } from "@/components/admin/order-actions";
import { OrderPayment } from "@/components/admin/receipts";
import { Wait } from "@/components/admin/wait";
import { deliveryLabel, mapUrl } from "@/components/order/order-logic";
import { CopyButton } from "@/components/shop/copy-button";
import { getDb } from "@/db/client";
import { formatPrice } from "@/lib/format";
import { typo } from "@/lib/text";
import { messages } from "@/messages";
import { getAdminOrder } from "@/server/admin-orders";
import { requireAdmin } from "@/server/admin-session";
import { getShopInfo } from "@/server/shop";

const text = messages.admin.order;
const names = { ...messages.cart.order.status, new: text.newStatus };

export const metadata: Metadata = { title: messages.admin.orders };

type Params = PageProps<"/admin/buyurtmalar/[id]">["params"];

export default function OrderPage({
  params,
}: PageProps<"/admin/buyurtmalar/[id]">) {
  return (
    <>
      <p>
        <Link href="/admin/buyurtmalar" className={`link ${styles.back}`}>
          {text.back}
        </Link>
      </p>
      <Suspense fallback={<Wait />}>
        <Order params={params} />
      </Suspense>
    </>
  );
}

async function Order({ params }: { params: Params }) {
  await connection();
  await requireAdmin("/admin/kirish");
  const id = idParam((await params).id);
  if (id === undefined) notFound();
  const [order, { timezone }] = await Promise.all([
    getAdminOrder(getDb(), id),
    getShopInfo(getDb()),
  ]);
  if (!order) notFound();

  return (
    <>
      <div className={styles.title}>
        <h1 className="heading">{text.heading(order.orderNumber)}</h1>
        <span className={`status status-${order.status}`} role="status">
          {names[order.status]}
        </span>
      </div>
      {order.nextStatuses.length > 0 && <AutoRefresh />}
      <OrderPayment order={order} timezone={timezone} />
      <div className={styles.columns}>
        <section className={styles.stack}>
          <dl className={styles.stack}>
            <div>
              <dt className="muted">{text.customer}</dt>
              <dd className={styles.words}>{typo(order.customerName)}</dd>
            </div>
            <div>
              <dt className="muted">{text.phone}</dt>
              <dd>
                <a className={`link ${styles.tap}`} href={`tel:${order.phone}`}>
                  {formatPhone(order.phone)}
                </a>
              </dd>
            </div>
            <div>
              <dt className="muted">{text.pickup}</dt>
              <dd className="lead">{formatWhen(order.pickupAt, timezone)}</dd>
            </div>
            <div>
              <dt className="muted">{text.address}</dt>
              {/* As typed: the copy goes to a courier or a map. */}
              <dd className={styles.text}>{order.deliveryAddress}</dd>
              <dd className={styles.actions}>
                <CopyButton
                  value={order.deliveryAddress}
                  copied={text.addressCopied}
                  failed={text.addressNotCopied}
                >
                  {text.copyAddress}
                </CopyButton>
                {order.location && (
                  <>
                    <a
                      className="btn btn-line btn-small"
                      href={mapUrl(order.location)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {text.openMap}
                    </a>
                    <CopyButton
                      value={`${order.location.lat}, ${order.location.lng}`}
                      copied={text.locationCopied}
                      failed={text.locationNotCopied}
                    >
                      {text.copyLocation}
                    </CopyButton>
                  </>
                )}
              </dd>
            </div>
            <div>
              <dt className="muted">{text.created}</dt>
              <dd>{formatWhen(order.createdAt, timezone)}</dd>
            </div>
            {order.note && (
              <div>
                <dt className="muted">{text.note}</dt>
                <dd className={styles.text}>{typo(order.note)}</dd>
              </div>
            )}
            {order.cancelReason && (
              <div>
                <dt className="muted">{text.cancelReason}</dt>
                <dd className={styles.text}>{typo(order.cancelReason)}</dd>
              </div>
            )}
          </dl>
          <OrderActions
            id={order.id}
            next={order.nextStatuses}
            isPaid={
              order.payment === "paid" || order.payment === "waiting_approval"
            }
          />
        </section>
        <section className={styles.stack}>
          <h2 className="group-name">{text.items}</h2>
          <ul>
            {order.items.map((item, index) => (
              <li key={index} className={styles.line}>
                <div className={styles.words}>
                  {item.productId === null ? (
                    <>
                      <b>{typo(item.productName)}</b>
                      <p className="small muted">{text.deleted}</p>
                    </>
                  ) : (
                    <Link
                      className="link"
                      href={`/admin/mahsulotlar/${item.productId}`}
                    >
                      {typo(item.productName)}
                    </Link>
                  )}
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
          <div className={styles.line}>
            <span>{text.pickup}</span>
            <span className={order.deliveryPrice ? "price" : undefined}>
              {deliveryLabel(order.deliveryPrice)}
            </span>
          </div>
          <div className="total">
            <span>{text.total}</span>
            <span className="sum">{formatPrice(order.total)}</span>
          </div>
          {order.cardText && (
            <div>
              <h2 className="group-name">{text.card}</h2>
              <p className={`greeting ${styles.text}`}>{typo(order.cardText)}</p>
            </div>
          )}
          <h2 className="group-name">{text.history}</h2>
          <ol>
            {order.history.map((entry, index) => (
              <li key={index} className={styles.line}>
                <div>
                  <b>{names[entry.status]}</b>
                  <p className="small muted">
                    {entry.by ??
                      (entry.status === "new"
                        ? text.byCustomer
                        : text.bySystem)}
                  </p>
                </div>
                <span>{formatWhen(entry.at, timezone)}</span>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </>
  );
}
