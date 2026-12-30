import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import styles from "@/components/admin/admin.module.css";
import { AutoRefresh } from "@/components/admin/auto-refresh";
import {
  formatPhone,
  formatWhen,
  idParam,
  param,
} from "@/components/admin/format";
import { listHref, Pager } from "@/components/admin/pager";
import { PaymentActions } from "@/components/admin/payment-actions";
import { ReceiptFile } from "@/components/admin/receipt-file";
import { AlsoSent } from "@/components/admin/receipts";
import { Wait } from "@/components/admin/wait";
import { getDb } from "@/db/client";
import { formatPrice } from "@/lib/format";
import { typo } from "@/lib/text";
import { messages } from "@/messages";
import { requireAdmin } from "@/server/admin-session";
import type { AdminPaymentRow, PaymentState } from "@/server/admin-types";
import { listAdminPayments } from "@/server/payments";
import { getShopInfo } from "@/server/shop";

const text = messages.admin.payment;
const PATH = "/admin/tolovlar";
/** What waits for the shop comes first. */
const STATES: PaymentState[] = [
  "waiting_approval",
  "refund_due",
  "pending",
  "paid",
  "refunded",
];

export const metadata: Metadata = { title: messages.admin.payments };

type Search = PageProps<"/admin/tolovlar">["searchParams"];

export default function PaymentsPage({
  searchParams,
}: PageProps<"/admin/tolovlar">) {
  return (
    <>
      <h1 className={`heading ${styles.title}`}>{messages.admin.payments}</h1>
      <Suspense fallback={<Wait />}>
        <Payments searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Payments({ searchParams }: { searchParams: Search }) {
  await connection();
  await requireAdmin("/admin/kirish");
  const query = await searchParams;
  const state =
    STATES.find((one) => one === param(query.holat)) ?? "waiting_approval";
  const [{ items, page, pageCount, counts }, { timezone }] = await Promise.all([
    listAdminPayments(getDb(), { state, page: idParam(query.sahifa) }),
    getShopInfo(getDb()),
  ]);
  const href = (next: PaymentState, number?: number) =>
    listHref(PATH, {
      holat: next === "waiting_approval" ? undefined : next,
      sahifa: number,
    });

  return (
    <>
      <AutoRefresh />
      <nav className="choices" aria-label={text.filter}>
        {STATES.map((one) => (
          <Link
            key={one}
            href={href(one)}
            className="choice"
            aria-current={one === state ? "page" : undefined}
          >
            {text.tab[one]} {counts[one]}
          </Link>
        ))}
      </nav>
      {items.length === 0 ? (
        <p className="empty">{text.none[state]}</p>
      ) : (
        <>
          {state === "waiting_approval" && (
            <p className={`note ${styles.remind}`}>{text.remind}</p>
          )}
          <ul className={styles.payments}>
            {items.map((payment) => (
              <li key={payment.orderId}>
                <PaymentCard payment={payment} timezone={timezone} />
              </li>
            ))}
          </ul>
        </>
      )}
      <Pager
        page={page}
        pageCount={pageCount}
        href={(number) => href(state, number)}
      />
    </>
  );
}

function PaymentCard({
  payment,
  timezone,
}: {
  payment: AdminPaymentRow;
  timezone: string;
}) {
  const { orderId, orderNumber, receipt, state, total } = payment;
  return (
    <article className={styles.payment}>
      <div className={styles.paymentHead}>
        <h2 className="group-name">
          {messages.admin.order.number(orderNumber)} ·{" "}
          {typo(payment.customerName)}
        </h2>
        <span className={`status status-${state}`}>{text.state[state]}</span>
        <p className="sum">{formatPrice(total)}</p>
      </div>
      <div className={receipt ? styles.withReceipt : undefined}>
        {receipt && (
          <ReceiptFile
            key={receipt.id}
            receipt={receipt}
            orderNumber={orderNumber}
          />
        )}
        <div>
          <a className={`link ${styles.back}`} href={`tel:${payment.phone}`}>
            {formatPhone(payment.phone)}
          </a>
          <p className="small muted">
            {receipt
              ? `${text.sent}: ${formatWhen(receipt.sentAt, timezone)}`
              : text.noReceipt}
          </p>
          <p className="small muted">
            {text.ordered}: {formatWhen(payment.createdAt, timezone)}
          </p>
          <Link
            className={`link ${styles.back}`}
            href={`/admin/buyurtmalar/${orderId}`}
          >
            {text.toOrder}
          </Link>
        </div>
      </div>
      {receipt && <AlsoSent receipt={receipt} />}
      <PaymentActions
        orderId={orderId}
        orderNumber={orderNumber}
        total={total}
        state={state}
        receipt={receipt}
      />
    </article>
  );
}
