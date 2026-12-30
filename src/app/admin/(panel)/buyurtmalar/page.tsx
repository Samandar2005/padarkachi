import type { Metadata } from "next";
import Form from "next/form";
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
import { Wait } from "@/components/admin/wait";
import { getDb } from "@/db/client";
import { formatPrice } from "@/lib/format";
import { typo } from "@/lib/text";
import { messages } from "@/messages";
import { listAdminOrders } from "@/server/admin-orders";
import { requireAdmin } from "@/server/admin-session";
import type { OrderStatus } from "@/server/orders";
import { getShopInfo } from "@/server/shop";

const text = messages.admin.order;
const payment = messages.admin.payment;
const PATH = "/admin/buyurtmalar";
const STATUSES: OrderStatus[] = [
  "new",
  "confirmed",
  "on_the_way",
  "delivered",
  "cancelled",
];
const names = { ...messages.cart.order.status, new: text.newStatus };

export const metadata: Metadata = { title: messages.admin.orders };

type Search = PageProps<"/admin/buyurtmalar">["searchParams"];

export default function OrdersPage({
  searchParams,
}: PageProps<"/admin/buyurtmalar">) {
  return (
    <>
      <h1 className={`heading ${styles.title}`}>{messages.admin.orders}</h1>
      <Suspense fallback={<Wait />}>
        <Orders searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Orders({ searchParams }: { searchParams: Search }) {
  await connection();
  await requireAdmin("/admin/kirish");
  const query = await searchParams;
  const status = STATUSES.find((one) => one === param(query.holat));
  const search = param(query.qidiruv).slice(0, 60);
  const [{ items, page, pageCount, counts }, { timezone }] = await Promise.all([
    listAdminOrders(getDb(), {
      status,
      search: search || undefined,
      page: idParam(query.sahifa),
    }),
    getShopInfo(getDb()),
  ]);
  const href = (next: OrderStatus | undefined, number?: number) =>
    listHref(PATH, { holat: next, qidiruv: search, sahifa: number });
  const filters = [
    {
      id: undefined,
      name: text.all,
      count: STATUSES.reduce((sum, one) => sum + counts[one], 0),
    },
    ...STATUSES.map((id) => ({ id, name: names[id], count: counts[id] })),
  ];

  return (
    <>
      <AutoRefresh />
      <nav className="choices" aria-label={text.filter}>
        {filters.map(({ id, name, count }) => (
          <Link
            key={name}
            href={href(id)}
            className="choice"
            aria-current={id === status ? "page" : undefined}
          >
            {name} {count}
          </Link>
        ))}
      </nav>
      <Form action={PATH} className={styles.filters}>
        {status && <input type="hidden" name="holat" value={status} />}
        <div className="field">
          <label htmlFor="qidiruv">{text.searchLabel}</label>
          <input
            key={search}
            id="qidiruv"
            className="input"
            type="search"
            name="qidiruv"
            maxLength={60}
            defaultValue={search}
          />
        </div>
        <button type="submit" className="btn btn-line">
          {messages.admin.search}
        </button>
      </Form>
      {items.length === 0 ? (
        <p className="empty">
          {status || search ? messages.admin.nothingFound : text.none}
        </p>
      ) : (
        <ul className="rows">
          {items.map((order) => (
            <li key={order.id}>
              <Link href={`${PATH}/${order.id}`} className="row-link">
                <div>
                  <b>
                    {text.number(order.orderNumber)} ·{" "}
                    {typo(order.customerName)}
                  </b>
                  <p>
                    {text.pickup}: {formatWhen(order.pickupAt, timezone)}
                  </p>
                  <p className="small muted">
                    {formatPhone(order.phone)} · {text.pieces(order.itemCount)}
                  </p>
                  <p className="small">
                    {payment.title}: {payment.state[order.payment]}
                  </p>
                </div>
                <div className="row-end">
                  <span className={`status status-${order.status}`}>
                    {names[order.status]}
                  </span>
                  <span className="price">{formatPrice(order.total)}</span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Pager
        page={page}
        pageCount={pageCount}
        href={(number) => href(status, number)}
      />
    </>
  );
}
