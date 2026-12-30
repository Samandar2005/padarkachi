import Link from "next/link";
import { formatPrice, formatPriceFrom } from "@/lib/format";
import { typo } from "@/lib/text";
import { messages } from "@/messages";
import type { ProductCard as Product } from "@/server/catalog";
import { AddButton } from "./add-button";
import { ProductImage } from "./product-image";

/** A product on its moon. Works in server and client components. */
export function ProductCard({
  product,
  eager,
}: {
  product: Product;
  /** For cards visible without scrolling. */
  eager?: boolean;
}) {
  const { slug, price, oldPrice, onlyVariant, inStock } = product;
  const name = typo(product.name);
  const href = `/mahsulot/${slug}` as const;
  const text = messages.product;

  return (
    <article className={inStock ? "moon" : "moon is-out"}>
      {oldPrice !== null && inStock && (
        <span className="moon-tag">
          {text.discount(Math.round((1 - price / oldPrice) * 100))}
        </span>
      )}
      <Link href={href} className="moon-link">
        <ProductImage
          image={product.image}
          eager={eager}
          sizes="(max-width: 760px) 45vw, 300px"
        />
        <h3>{name}</h3>
      </Link>
      {onlyVariant && <p className="small muted">{typo(onlyVariant.label)}</p>}
      <p className="price">
        {product.hasSeveralPrices ? formatPriceFrom(price) : formatPrice(price)}
        {oldPrice !== null && (
          <s>
            <span className="sr-only">{text.oldPrice}: </span>
            {formatPrice(oldPrice)}
          </s>
        )}
      </p>
      {!inStock ? (
        <p className="moon-out">{text.outOfStock}</p>
      ) : onlyVariant ? (
        <AddButton variantId={onlyVariant.id} name={name} />
      ) : (
        <Link
          href={href}
          className="btn btn-line btn-small"
          aria-label={text.chooseLabel(name)}
        >
          {text.choose}
        </Link>
      )}
    </article>
  );
}
