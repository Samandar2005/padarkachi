import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import styles from "@/components/admin/admin.module.css";
import { LoginForm } from "@/components/admin/login-form";
import { ToTelegramLogin } from "@/components/admin/telegram-login";
import { Wait } from "@/components/admin/wait";
import { OutsideTelegram } from "@/components/telegram/telegram-app";
import { messages } from "@/messages";
import { requireAdmin } from "@/server/admin-session";
import { HttpError } from "@/server/http";

const text = messages.admin.login;

export const metadata: Metadata = { title: text.title };

export default function LoginPage() {
  return (
    <main className={styles.login}>
      <h1 className="heading">{text.title}</h1>
      <Suspense fallback={<Wait />}>
        <Form />
      </Suspense>
    </main>
  );
}

async function Form() {
  await connection();
  const signedIn = await requireAdmin().then(
    () => true,
    (error: unknown) => {
      if (error instanceof HttpError) return false;
      throw error;
    },
  );
  if (signedIn) redirect("/admin");
  // `requireAdmin` sends everyone here: the server cannot see Telegram.
  return (
    <>
      <OutsideTelegram>
        <LoginForm />
      </OutsideTelegram>
      <ToTelegramLogin />
    </>
  );
}
