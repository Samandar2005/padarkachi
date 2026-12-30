"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { addToCart } from "@/components/shop/cart-store";
import { showToast } from "@/components/shop/toaster";
import { MAX_LINE_QUANTITY } from "@/lib/cart-limits";
import { formatPrice } from "@/lib/format";
import { messages } from "@/messages";
import type { ProductDetails } from "@/server/catalog";
import styles from "./catalog.module.css";

const text = messages.catalog.product;
const shared = messages.product;

/** Price, variant and quantity of one product. Labels arrive ready for screen. */
export function BuyBox({
  name,
  variants,
}: {
  name: string;
  variants: ProductDetails["variants"];
}) {
  const id = useId();
  const [chosen, setChosen] = useState<number>();
  const [wanted, setWanted] = useState(1);
  const [added, setAdded] = useState(false);

  // Stock can change while the page is kept, so both choices are checked anew.
  const available =
    variants.find((v) => v.id === chosen && v.stock > 0) ??
    variants.find((v) => v.stock > 0);
  const variant =
    available ?? variants.toSorted((a, b) => a.price - b.price)[0];
  if (!variant) return null;
  const max = Math.min(variant.stock, MAX_LINE_QUANTITY);
  const quantity = Math.max(1, Math.min(wanted, max));
  const { price, oldPrice } = variant;

  function add(variantId: number) {
    if (addToCart(Array<number>(quantity).fill(variantId))) {
      setAdded(true);
      showToast(shared.added(name));
    } else {
      showToast(shared.cartFull);
    }
  }

  return (
    <div className={styles.buy}>
      <p className={styles.price}>
        <span className="sum">{formatPrice(price)}</span>
        {oldPrice !== null && (
          <>
            <s className="muted">
              <span className="sr-only">{shared.oldPrice}: </span>
              {formatPrice(oldPrice)}
            </s>
            {available && (
              <span className={styles.discount}>
                {shared.discount(Math.round((1 - price / oldPrice) * 100))}
              </span>
            )}
          </>
        )}
      </p>

      {(variants.length > 1 || available) && (
        <fieldset className={styles.variants}>
          <legend className="group-name">{text.variants}</legend>
          <div className="choices">
            {variants.map((v) => (
              <label key={v.id} className="choice">
                <input
                  type="radio"
                  name={id}
                  checked={v.id === available?.id}
                  disabled={v.stock === 0}
                  onChange={() => setChosen(v.id)}
                />
                {v.label}
                {v.stock === 0 && (
                  <span className="sr-only">, {text.soldOut}</span>
                )}
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {available ? (
        <>
          {available.stock <= 5 && (
            <p className={styles.last}>{text.lastOnes(available.stock)}</p>
          )}
          <div className={styles.amount}>
            <div className="qty" role="group" aria-label={text.quantity}>
              <button
                type="button"
                aria-label={text.less}
                disabled={quantity <= 1}
                onClick={() => setWanted(quantity - 1)}
              >
                −
              </button>
              <output>{quantity}</output>
              <button
                type="button"
                aria-label={text.more}
                disabled={quantity >= max}
                onClick={() => setWanted(quantity + 1)}
              >
                +
              </button>
            </div>
            <p role="status" aria-atomic="true">
              {text.total}{" "}
              <b className="price">{formatPrice(price * quantity)}</b>
            </p>
          </div>
          <div className={styles.actions}>
            <button type="button" className="btn" onClick={() => add(available.id)}>
              {text.add}
            </button>
            {added && (
              <Link href="/savat" className="btn btn-line">
                {text.toCart}
              </Link>
            )}
          </div>
        </>
      ) : (
        <p className={styles.last}>{shared.outOfStock}</p>
      )}
    </div>
  );
}
