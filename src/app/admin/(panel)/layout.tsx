import { connection } from "next/server";
import { Suspense } from "react";
import styles from "@/components/admin/admin.module.css";
import { LogoutButton } from "@/components/admin/logout-button";
import { AdminNav, NavLinks } from "@/components/admin/nav";
import { messages } from "@/messages";
import { requireAdmin } from "@/server/admin-session";

export default function PanelLayout({ children }: LayoutProps<"/admin">) {
  return (
    <div className={styles.frame}>
      <header className={styles.top}>
        <span className={styles.who}>
          <Suspense>
            <AdminName />
          </Suspense>
        </span>
        <a className={`link ${styles.site}`} href="/" target="_blank">
          {messages.admin.openSite}
        </a>
        <LogoutButton />
      </header>
      <main className={styles.main}>{children}</main>
      <Suspense fallback={<NavLinks />}>
        <AdminNav />
      </Suspense>
    </div>
  );
}

async function AdminName() {
  await connection();
  const { name } = await requireAdmin("/admin/kirish");
  return name;
}
