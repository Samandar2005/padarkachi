import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { Checkout } from "@/components/order/checkout";
import { CheckoutWait } from "@/components/order/checkout-wait";
import { getDb } from "@/db/client";
import { messages } from "@/messages";
import { pickupDays, shopClock } from "@/server/pickup";
import { getShopInfo } from "@/server/shop";
import { getTelegram } from "@/server/telegram-config";

export const metadata: Metadata = {
  title: messages.cart.title,
  robots: { index: false },
};

export default function CartPage() {
  return (
    <div className="page inner">
      <h1 className="title">{messages.cart.title}</h1>
      <Suspense fallback={<CheckoutWait />}>
        <CheckoutWithTimes />
      </Suspense>
    </div>
  );
}

async function CheckoutWithTimes() {
  await connection();
  const shop = await getShopInfo(getDb());
  const now = new Date();
  return (
    <Checkout
      days={pickupDays(now, shop)}
      today={shopClock(now, shop.timezone).date}
      shopPhone={shop.phone}
      telegram={getTelegram() !== null}
    />
  );
}
