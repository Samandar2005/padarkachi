import Link from "next/link";
import { ProductCard } from "@/components/shop/product-card";
import { getDb } from "@/db/client";
import { typo } from "@/lib/text";
import { messages } from "@/messages";
import { listProducts, type ProductDetails } from "@/server/catalog";
import { BuyBox } from "./buy-box";
import { catalogHref } from "./catalog-query";
import styles from "./catalog.module.css";
import { Gallery } from "./gallery";

const text = messages.catalog.product;

export function ProductView({ product }: { product: ProductDetails }) {
  const { category, description, images, variants } = product;
  const name = typo(product.name);

  return (
    <div className={styles.product}>
      <Gallery images={images} inStock={variants.some((v) => v.stock > 0)} />
      <div className={styles.info}>
        <h1 className="title">{name}</h1>
        <Link
          href={catalogHref({ category: category.slug, page: 1 })}
          className={`link ${styles.categoryLink}`}
        >
          {typo(category.name)}
        </Link>
        <BuyBox
          name={name}
          variants={variants.map((v) => ({ ...v, label: typo(v.label) }))}
        />
        <p className="small muted">{text.delivery}</p>
        {description && (
          <section>
            <h2 className="group-name">{text.description}</h2>
            <p className={styles.description}>{typo(description)}</p>
          </section>
        )}
      </div>
    </div>
  );
}

/** Up to four other products of the same category. */
export async function RelatedProducts({
  categorySlug,
  except,
}: {
  categorySlug: string;
  except: string;
}) {
  const { items } = await listProducts(getDb(), { categorySlug, pageSize: 5 });
  const others = items.filter((item) => item.slug !== except).slice(0, 4);
  if (others.length === 0) return null;

  return (
    <section className={styles.related}>
      <h2 className="heading">{text.related}</h2>
      <div className="moons">
        {others.map((item) => (
          <ProductCard key={item.slug} product={item} />
        ))}
      </div>
    </section>
  );
}

export function ProductWait() {
  return (
    <div className={styles.product} aria-busy="true">
      <span className="sr-only">{messages.common.loading}</span>
      <div className={`wait ${styles.gallery} ${styles.photoWait}`} />
      <div className={`wait ${styles.infoWait}`} />
    </div>
  );
}
