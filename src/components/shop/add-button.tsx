"use client";

import { useRouter } from "next/navigation";
import { messages } from "@/messages";
import { addToCart, useCart } from "./cart-store";
import { showToast } from "./toaster";

/** Puts one variant in the cart; once it is there, opens the cart. */
export function AddButton({
  variantId,
  name,
}: {
  variantId: number;
  name: string;
}) {
  const router = useRouter();
  const inCart = useCart().items.some((item) => item.variantId === variantId);
  const text = messages.product;

  function press() {
    if (inCart) router.push("/savat");
    else if (addToCart([variantId])) showToast(text.added(name));
    else showToast(text.cartFull);
  }

  return (
    <button
      type="button"
      className="btn btn-line btn-small"
      aria-pressed={inCart}
      aria-label={inCart ? text.inCartLabel(name) : text.toCartLabel(name)}
      onClick={press}
    >
      {inCart ? text.inCart : text.toCart}
    </button>
  );
}
