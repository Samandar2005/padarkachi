"use client";

import Link from "next/link";
import { useState } from "react";
import { ProductCard } from "@/components/shop/product-card";
import { formatPrice } from "@/lib/format";
import { typo } from "@/lib/text";
import { messages } from "@/messages";
import type { ProductCard as Product } from "@/server/catalog";
import styles from "./home.module.css";

const text = messages.home.finder;
const LIMITS = [200_000, 350_000, 500_000, 1_000_000];
const MAX_SHOWN = 8;

export function Finder({
  categories,
  products,
}: {
  categories: { slug: string; name: string }[];
  /** In stock, the cheapest first. */
  products: Product[];
}) {
  // An empty string means "any" in both.
  const [kind, setKind] = useState(categories[0]?.slug ?? "");
  const [limit, setLimit] = useState("350000");

  const ofKind = products.filter(
    ({ category }) => kind === "" || category.slug === kind,
  );
  const found = ofKind
    .filter(({ price }) => limit === "" || price <= Number(limit))
    .slice(0, MAX_SHOWN);
  const cheapest = ofKind[0]?.price;

  const query = new URLSearchParams();
  if (kind !== "") query.set("turi", kind);
  if (limit !== "") query.set("narx", limit);

  return (
    <>
      <p className="say">
        {text.before}{" "}
        <select
          aria-label={text.kind}
          value={kind}
          onChange={(event) => setKind(event.target.value)}
        >
          {categories.map(({ slug, name }) => (
            <option key={slug} value={slug}>
              {(messages.home.kinds[slug] ?? typo(name)).toLowerCase()}
            </option>
          ))}
          <option value="">{text.anyKind}</option>
        </select>{" "}
        {text.middle}
        <br />
        {text.priceBefore}{" "}
        <select
          aria-label={text.maxPrice}
          value={limit}
          onChange={(event) => setLimit(event.target.value)}
        >
          {LIMITS.map((price) => (
            <option key={price} value={price}>
              {text.upTo(formatPrice(price))}
            </option>
          ))}
          <option value="">{text.anyPrice}</option>
        </select>
      </p>
      <p className="sr-only" role="status">
        {found.length > 0 ? text.found(found.length) : text.nothing}
      </p>

      {found.length > 0 ? (
        <div className={`moons ${styles.found}`}>
          {found.map((product) => (
            <ProductCard key={product.slug} product={product} />
          ))}
        </div>
      ) : (
        <div className={`lead ${styles.found}`}>
          {cheapest === undefined ? (
            <p>{text.nothingAtAll}</p>
          ) : (
            <>
              <p>
                {text.nothing} {text.cheapest(formatPrice(cheapest))}
              </p>
              <button
                type="button"
                className={`btn ${styles.raise}`}
                onClick={() =>
                  setLimit(
                    String(LIMITS.find((price) => price >= cheapest) ?? ""),
                  )
                }
              >
                {text.raise}
              </button>
            </>
          )}
        </div>
      )}
      <p className={styles.more}>
        <Link
          href={query.size > 0 ? `/katalog?${query}` : "/katalog"}
          className="btn btn-quiet"
        >
          {text.toCatalog}
        </Link>
      </p>
    </>
  );
}
