import type { Db } from "@/db/client";
import { storeSettings } from "@/db/schema";

export type PaymentCard = {
  /** Sixteen digits without spaces. */
  number: string;
  holder: string | null;
};

/** Where customers send the money; null while the owner has not set a card. */
export async function getPaymentCard(db: Db): Promise<PaymentCard | null> {
  const [shop] = await db
    .select({
      number: storeSettings.cardNumber,
      holder: storeSettings.cardHolder,
    })
    .from(storeSettings);
  return shop?.number ? { number: shop.number, holder: shop.holder } : null;
}
