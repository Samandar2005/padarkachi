import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import styles from "@/components/admin/admin.module.css";
import { MyTelegram } from "@/components/admin/my-telegram";
import { SettingsForm } from "@/components/admin/settings-form";
import { TelegramStatusBlock } from "@/components/admin/telegram-status";
import { Wait } from "@/components/admin/wait";
import { getDb } from "@/db/client";
import { messages } from "@/messages";
import { requireAdmin } from "@/server/admin-session";
import { getAdminTelegram } from "@/server/admin-telegram";
import { getPaymentCard } from "@/server/payments";
import { getShopInfo } from "@/server/shop";

export const metadata: Metadata = { title: messages.admin.settings };

export default function SettingsPage() {
  return (
    <>
      <h1 className={`heading ${styles.title}`}>{messages.admin.settings}</h1>
      <Suspense fallback={<Wait />}>
        <Settings />
      </Suspense>
      <Suspense fallback={<Wait />}>
        <Mine />
      </Suspense>
      {/* On its own: it waits for Telegram, the form does not. */}
      <Suspense fallback={<Wait />}>
        <TelegramStatusBlock />
      </Suspense>
    </>
  );
}

async function Settings() {
  await connection();
  await requireAdmin("/admin/kirish");
  const [{ phone, workingHours, deliveryPrice }, card] = await Promise.all([
    getShopInfo(getDb()),
    getPaymentCard(getDb()),
  ]);
  return (
    <SettingsForm
      phone={phone}
      workingHours={workingHours}
      deliveryPrice={deliveryPrice}
      card={card}
    />
  );
}

async function Mine() {
  await connection();
  const admin = await requireAdmin("/admin/kirish");
  const text = messages.telegram.mine;
  return (
    <section className={styles.telegram}>
      <h2 className="heading">{text.title}</h2>
      <p>{text.about}</p>
      <MyTelegram {...await getAdminTelegram(getDb(), admin.id)} />
    </section>
  );
}
