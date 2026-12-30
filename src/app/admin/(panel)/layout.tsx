import { connection } from "next/server";
import { Suspense } from "react";
import styles from "@/components/admin/admin.module.css";
import { LogoutButton } from "@/components/admin/logout-button";
import { AdminNav, NavLinks } from "@/components/admin/nav";
import { OutsideTelegram } from "@/components/telegram/telegram-app";
import { getDb } from "@/db/client";
import { messages } from "@/messages";
import { requireAdmin } from "@/server/admin-session";
import { listAdminPayments } from "@/server/payments";

export default function PanelLayout({ children }: LayoutProps<"/admin">) {
  return (
    <div className={styles.frame}>
      <header className={styles.top}>
        <span className={styles.who}>
          <Suspense>
            <AdminName />
          </Suspense>
        </span>
        {/* Inside Telegram the bot has a button for each, and signs in. */}
        <OutsideTelegram>
          <a className={`link ${styles.site}`} href="/" target="_blank">
            {messages.admin.openSite}
          </a>
          <LogoutButton />
        </OutsideTelegram>
      </header>
      <main className={styles.main}>{children}</main>
      <Suspense fallback={<NavLinks />}>
        <Nav />
      </Suspense>
    </div>
  );
}

async function Nav() {
  await connection();
  await requireAdmin("/admin/kirish");
  const { counts } = await listAdminPayments(getDb(), {
    state: "waiting_approval",
  });
  return <AdminNav waiting={counts.waiting_approval} />;
}

async function AdminName() {
  await connection();
  const { name } = await requireAdmin("/admin/kirish");
  return name;
}
