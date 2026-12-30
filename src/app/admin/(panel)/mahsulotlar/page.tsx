import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import styles from "@/components/admin/admin.module.css";
import { idParam, param } from "@/components/admin/format";
import { listHref, Pager } from "@/components/admin/pager";
import { Wait } from "@/components/admin/wait";
import { ProductImage } from "@/components/shop/product-image";
import { getDb } from "@/db/client";
import { formatPrice, formatPriceFrom } from "@/lib/format";
import { typo } from "@/lib/text";
import { messages } from "@/messages";
import { listAdminCategories } from "@/server/admin-categories";
import { listAdminProducts } from "@/server/admin-products";
import { requireAdmin } from "@/server/admin-session";

const text = messages.admin.product;
const PATH = "/admin/mahsulotlar";

export const metadata: Metadata = { title: messages.admin.products };

type Search = PageProps<"/admin/mahsulotlar">["searchParams"];

export default function ProductsPage({
  searchParams,
}: PageProps<"/admin/mahsulotlar">) {
  return (
    <>
      <div className={styles.title}>
        <h1 className="heading">{messages.admin.products}</h1>
        <Link href={`${PATH}/yangi`} className="btn">
          {text.add}
        </Link>
      </div>
      <Suspense fallback={<Wait />}>
        <Products searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Products({ searchParams }: { searchParams: Search }) {
  await connection();
  await requireAdmin("/admin/kirish");
  const query = await searchParams;
  const search = param(query.qidiruv).slice(0, 120);
  const categoryId = idParam(query.toifa);
  const [{ items, page, pageCount }, categories] = await Promise.all([
    listAdminProducts(getDb(), {
      search: search || undefined,
      categoryId,
      page: idParam(query.sahifa),
    }),
    listAdminCategories(getDb()),
  ]);

  return (
    <>
      <Form action={PATH} className={styles.filters}>
        <div className="field">
          <label htmlFor="qidiruv">{text.searchLabel}</label>
          <input
            key={search}
            id="qidiruv"
            className="input"
            type="search"
            name="qidiruv"
            maxLength={120}
            defaultValue={search}
          />
        </div>
        <div className="field">
          <label htmlFor="toifa">{text.category}</label>
          <select
            key={categoryId}
            id="toifa"
            className="input"
            name="toifa"
            defaultValue={categoryId ?? ""}
          >
            <option value="">{text.allCategories}</option>
            {categories.map(({ id, name }) => (
              <option key={id} value={id}>
                {typo(name)}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className="btn btn-line">
          {messages.admin.search}
        </button>
      </Form>
      {items.length === 0 ? (
        <p className="empty">
          {search || categoryId ? messages.admin.nothingFound : text.none}
        </p>
      ) : (
        <ul className="rows">
          {items.map((product) => (
            <li key={product.id}>
              <Link href={`${PATH}/${product.id}`} className="row-link row-media">
                <ProductImage image={product.image} sizes="72px" />
                <div>
                  <b>{typo(product.name)}</b>
                  <p className="small muted">
                    {product.isGiftBox
                      ? text.giftBox
                      : typo(product.categoryName)}
                  </p>
                  <p className="price">
                    {product.minPrice === null
                      ? text.noVariant
                      : product.minPrice === product.maxPrice
                        ? formatPrice(product.minPrice)
                        : formatPriceFrom(product.minPrice)}
                  </p>
                  <p className="small">
                    {text.stock(product.stock)} ·{" "}
                    {product.isActive ? text.visible : <b>{text.hidden}</b>}
                  </p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Pager
        page={page}
        pageCount={pageCount}
        href={(number) =>
          listHref(PATH, {
            qidiruv: search,
            toifa: categoryId,
            sahifa: number,
          })
        }
      />
    </>
  );
}
