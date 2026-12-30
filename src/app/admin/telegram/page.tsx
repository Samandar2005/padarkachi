import type { Metadata } from "next";
import styles from "@/components/admin/admin.module.css";
import { TelegramLogin } from "@/components/admin/telegram-login";
import { messages } from "@/messages";

export const metadata: Metadata = { title: messages.telegram.panel.title };

/** Opened by the button of the bot. Shows nothing that needs a session. */
export default function TelegramLoginPage() {
  return (
    <main className={styles.login}>
      <TelegramLogin />
    </main>
  );
}
