import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import styles from "@/components/admin/admin.module.css";
import { SettingsForm } from "@/components/admin/settings-form";
import { TelegramStatusBlock } from "@/components/admin/telegram-status";
import { Wait } from "@/components/admin/wait";
import { getDb } from "@/db/client";
import { messages } from "@/messages";
import { requireAdmin } from "@/server/admin-session";
import { getShopInfo } from "@/server/shop";

export const metadata: Metadata = { title: messages.admin.settings };

export default function SettingsPage() {
  return (
    <>
      <h1 className={`heading ${styles.title}`}>{messages.admin.settings}</h1>
      <Suspense fallback={<Wait />}>
        <Settings />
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
  const { phone, workingHours } = await getShopInfo(getDb());
  return <SettingsForm phone={phone} workingHours={workingHours} />;
}
