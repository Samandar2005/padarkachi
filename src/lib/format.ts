import { messages } from "@/messages";

// Written out instead of Intl: the server and every browser must agree on the
// text, and not all of them know the Uzbek number format.
const grouped = (som: number) =>
  String(Math.round(som)).replace(/\B(?=(\d{3})+$)/g, "\u00a0");

/** 1250000 becomes "1 250 000 so‘m" (with non-breaking spaces). */
export function formatPrice(som: number): string {
  return messages.common.price(grouped(som));
}

/** The same with "from": some variants cost more. */
export function formatPriceFrom(som: number): string {
  return messages.common.priceFrom(grouped(som));
}
