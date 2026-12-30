"use client";

import Link from "next/link";
import { setQuantity } from "@/components/shop/cart-store";
import { ProductImage } from "@/components/shop/product-image";
import { showToast } from "@/components/shop/toaster";
import { MAX_LINE_QUANTITY } from "@/lib/cart-limits";
import { formatPrice } from "@/lib/format";
import { typo } from "@/lib/text";
import { messages } from "@/messages";
import type { CartItem } from "@/server/cart";
import styles from "./order.module.css";
import type { Quote } from "./use-quote";

const text = messages.cart;

export function CartLines({
  items,
  quote,
  fresh,
  onChange,
  onRemove,
}: {
  items: CartItem[];
  quote: Quote | null;
  fresh: boolean;
  onChange: () => void;
  onRemove: () => void;
}) {
  return (
    <ul
      aria-label={text.lines}
      aria-busy={!fresh}
      tabIndex={-1}
      data-focus="cart"
      className={styles.lines}
    >
      {items.map((item) => (
        <CartRow
          key={item.variantId}
          item={item}
          quote={quote}
          onChange={onChange}
          onRemove={onRemove}
        />
      ))}
    </ul>
  );
}

function CartRow({
  item: { variantId, quantity },
  quote,
  onChange,
  onRemove,
}: {
  item: CartItem;
  quote: Quote | null;
  onChange: () => void;
  onRemove: () => void;
}) {
  const line = quote?.lines.get(variantId);
  const product = line && "unitPrice" in line ? line : null;
  const name = typo(quote?.names.get(variantId) ?? text.unknownProduct);
  const problem = line?.problem;
  const available =
    problem?.code === "insufficient_stock" ? problem.available : 0;

  function change(next: number) {
    setQuantity(variantId, next);
    onChange();
  }

  function remove() {
    setQuantity(variantId, 0);
    showToast(text.removed(name));
    onRemove();
  }

  return (
    <li className="cart-line">
      {line ? (
        <ProductImage image={product?.image ?? null} sizes="84px" />
      ) : (
        <div className={`wait ${styles.photoWait}`} />
      )}
      <div>
        {product ? (
          <>
            <b>
              <Link
                href={`/mahsulot/${product.productSlug}`}
                className={styles.name}
              >
                {name}
              </Link>
            </b>
            <p className="small muted">
              {typo(product.variantLabel)}
              {product.quantity > 1 && (
                <>
                  {", "}
                  <span className={styles.each}>
                    {text.each(product.quantity, formatPrice(product.unitPrice))}
                  </span>
                </>
              )}
            </p>
            <p className="price">{formatPrice(product.lineTotal)}</p>
          </>
        ) : line ? (
          <b>{name}</b>
        ) : (
          <div className={`wait ${styles.textWait}`} />
        )}
      </div>
      <div className={styles.controls}>
        {(!problem || available > 0) && (
          <div className="qty" role="group" aria-label={text.quantity(name)}>
            <button
              type="button"
              aria-label={text.less(name)}
              disabled={quantity <= 1}
              onClick={() => change(quantity - 1)}
            >
              −
            </button>
            <output>{quantity}</output>
            <button
              type="button"
              aria-label={text.more(name)}
              disabled={quantity >= MAX_LINE_QUANTITY}
              onClick={() => change(quantity + 1)}
            >
              +
            </button>
          </div>
        )}
        {!problem && (
          <button
            type="button"
            className="icon-btn"
            aria-label={text.removeLabel(name)}
            onClick={remove}
          >
            <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
              <path d="m7 7 10 10M17 7 7 17" />
            </svg>
          </button>
        )}
      </div>
      {problem && (
        <div className={styles.problem}>
          <p className="error" tabIndex={-1} data-focus="problem">
            {problem.code === "unavailable"
              ? text.unavailable
              : available === 0
                ? text.soldOut
                : text.onlyLeft(available)}
          </p>
          {available > 0 && (
            <button
              type="button"
              className="btn btn-line btn-small"
              onClick={() => change(available)}
            >
              {text.setTo(available)}
            </button>
          )}
          <button
            type="button"
            className="btn btn-quiet btn-small"
            aria-label={text.removeLabel(name)}
            onClick={remove}
          >
            {text.remove}
          </button>
        </div>
      )}
    </li>
  );
}
