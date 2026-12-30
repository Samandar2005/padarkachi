"use client";

import { useSyncExternalStore } from "react";
import {
  MAX_CARD_TEXT,
  MAX_CART_LINES,
  MAX_LINE_QUANTITY,
} from "@/lib/cart-limits";

// The cart lives in this browser. It holds ids and quantities only: names,
// prices and stock always come from the server.

export type CartItem = { variantId: number; quantity: number };
export type Cart = { items: CartItem[]; cardText: string };

const KEY = "padarka.cart.v1";
const EMPTY: Cart = { items: [], cardText: "" };

const listeners = new Set<() => void>();
let current: Cart | undefined;

const isCount = (value: unknown, max: number): value is number =>
  Number.isInteger(value) && Number(value) >= 1 && Number(value) <= max;

/** Storage can hold anything: an old version, or something edited by hand. */
function parse(text: string | null): Cart {
  if (!text) return EMPTY;
  try {
    const value = JSON.parse(text) as Partial<Cart> | null;
    const items = new Map<number, number>();
    for (const item of Array.isArray(value?.items) ? value.items : []) {
      const { variantId, quantity } = item ?? {};
      if (!isCount(variantId, 2_147_483_647)) continue;
      if (!isCount(quantity, MAX_LINE_QUANTITY)) continue;
      if (items.size < MAX_CART_LINES) items.set(variantId, quantity);
    }
    const cardText = typeof value?.cardText === "string" ? value.cardText : "";
    return {
      items: [...items].map(([variantId, quantity]) => ({
        variantId,
        quantity,
      })),
      cardText: cardText.slice(0, MAX_CARD_TEXT),
    };
  } catch {
    return EMPTY;
  }
}

function read(): Cart {
  if (current === undefined) {
    try {
      current = parse(localStorage.getItem(KEY));
    } catch {
      // Storage can be blocked; the cart then lasts until the tab closes.
      current = EMPTY;
    }
  }
  return current;
}

function write(cart: Cart) {
  current = cart;
  try {
    localStorage.setItem(KEY, JSON.stringify(cart));
  } catch {
    // See `read`.
  }
  for (const listener of listeners) listener();
}

function onStorage(event: StorageEvent) {
  // The key is null when the whole storage was cleared.
  if (event.key !== KEY && event.key !== null) return;
  current = undefined;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  if (listeners.size === 0) window.addEventListener("storage", onStorage);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener("storage", onStorage);
  };
}

/** Empty on the server and during hydration, then the saved cart. */
export function useCart(): Cart {
  return useSyncExternalStore(subscribe, read, () => EMPTY);
}

/** False on the server and during hydration, when the cart is not known yet. */
export function useCartReady(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}

/**
 * Adds one of each, all or nothing. False when the cart has no room for them.
 * A greeting joins the one that is already there, because an order has one card.
 */
export function addToCart(variantIds: number[], greeting = ""): boolean {
  const { items, cardText } = read();
  const quantities = new Map(items.map((i) => [i.variantId, i.quantity]));
  for (const id of variantIds) quantities.set(id, (quantities.get(id) ?? 0) + 1);
  if (
    quantities.size > MAX_CART_LINES ||
    [...quantities.values()].some((quantity) => quantity > MAX_LINE_QUANTITY)
  ) {
    return false;
  }
  const text = greeting.trim();
  write({
    items: [...quantities].map(([variantId, quantity]) => ({
      variantId,
      quantity,
    })),
    cardText:
      text === "" || cardText.split("\n").includes(text)
        ? cardText
        : [cardText, text].filter(Boolean).join("\n").slice(0, MAX_CARD_TEXT),
  });
  return true;
}

/** Zero removes the line. */
export function setQuantity(variantId: number, quantity: number) {
  const cart = read();
  const next = Math.min(Math.trunc(quantity), MAX_LINE_QUANTITY);
  write({
    ...cart,
    items:
      next < 1
        ? cart.items.filter((item) => item.variantId !== variantId)
        : cart.items.map((item) =>
            item.variantId === variantId ? { ...item, quantity: next } : item,
          ),
  });
}

export function setCardText(text: string) {
  write({ ...read(), cardText: text.slice(0, MAX_CARD_TEXT) });
}

export function clearCart() {
  write(EMPTY);
}
