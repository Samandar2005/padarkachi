import { getEnv } from "@/env";

export type PaymentCard = {
  /** Sixteen digits without spaces. */
  number: string;
  holder: string | null;
};

/** Where customers send the money; null while the owner has not set a card. */
export function getPaymentCard(): PaymentCard | null {
  const { PAYMENT_CARD_NUMBER: number, PAYMENT_CARD_HOLDER: holder } = getEnv();
  return number ? { number, holder: holder ?? null } : null;
}
