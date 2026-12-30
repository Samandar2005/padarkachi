import Link from "next/link";
import { connection } from "next/server";
import { ProductCard } from "@/components/shop/product-card";
import { getDb } from "@/db/client";
import { typo } from "@/lib/text";
import { messages } from "@/messages";
import { listCategories, listProducts } from "@/server/catalog";
import { CatalogFilters } from "./catalog-filters";
import {
  catalogHref,
  parseCatalogQuery,
  toProductQuery,
  type CatalogParams,
} from "./catalog-query";
import styles from "./catalog.module.css";

const text = messages.catalog.list;

export async function CatalogView({
  searchParams,
}: {
  searchParams: Promise<CatalogParams>;
}) {
  const params = await searchParams;
  await connection();
  const db = getDb();
  const categories = await listCategories(db);
  const asked = parseCatalogQuery(params);
  const query = {
    ...asked,
    category: categories.find((c) => c.slug === asked.category)?.slug,
  };
  const { items, total, page, pageCount } = await listProducts(
    db,
    toProductQuery(query),
  );
  const filtered =
    query.category !== undefined ||
    query.search !== undefined ||
    query.maxPrice !== undefined;

  return (
    <>
      <CatalogFilters query={query} />
      <nav aria-label={text.categories}>
        <ul className={styles.categories}>
          {[{ slug: undefined, name: text.all }, ...categories].map(
            ({ slug, name }) => (
              <li key={slug ?? ""}>
                <Link
                  href={catalogHref({ ...query, category: slug, page: 1 })}
                  className={styles.category}
                  aria-current={query.category === slug ? "true" : undefined}
                  scroll={false}
                >
                  {typo(name)}
                </Link>
              </li>
            ),
          )}
        </ul>
      </nav>

      <p className={`muted ${styles.found}`} role="status">
        {text.found(total)}
      </p>

      {items.length > 0 ? (
        <>
          <h2 className="sr-only">{text.results}</h2>
          <div className="moons">
            {items.map((product, index) => (
              <ProductCard
                key={product.slug}
                product={product}
                eager={index < 4}
              />
            ))}
          </div>
        </>
      ) : total > 0 ? (
        <div className="empty">
          <h2 className="heading">{text.beyondTitle}</h2>
          <p>{text.beyondText}</p>
          <Link href={catalogHref({ ...query, page: 1 })} className="btn">
            {text.firstPage}
          </Link>
        </div>
      ) : filtered ? (
        <div className="empty">
          <h2 className="heading">{text.nothingTitle}</h2>
          <p>{text.nothingText}</p>
          <Link href="/katalog" className="btn">
            {text.clear}
          </Link>
        </div>
      ) : (
        <p className="empty">{text.emptyShop}</p>
      )}

      {items.length > 0 && pageCount > 1 && (
        <nav className={styles.pages} aria-label={text.pages}>
          {page > 1 && (
            <Link
              href={catalogHref({ ...query, page: page - 1 })}
              className="btn btn-line btn-small"
            >
              {text.previous}
            </Link>
          )}
          <span>{text.pageOf(page, pageCount)}</span>
          {page < pageCount && (
            <Link
              href={catalogHref({ ...query, page: page + 1 })}
              className="btn btn-line btn-small"
            >
              {text.next}
            </Link>
          )}
        </nav>
      )}
    </>
  );
}

export function CatalogWait() {
  return (
    <div aria-busy="true">
      <span className="sr-only">{messages.common.loading}</span>
      <div className={`wait ${styles.filtersWait}`} />
      <div className={`moons ${styles.moonsWait}`}>
        {[0, 1, 2, 3].map((item) => (
          <div key={item} className={`wait ${styles.cardWait}`} />
        ))}
      </div>
    </div>
  );
}
