"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { messages } from "@/messages";
import styles from "./admin.module.css";

const text = messages.admin;

const PAGES = [
  ["/admin/tolovlar", "payments"],
  ["/admin/buyurtmalar", "orders"],
  ["/admin/mahsulotlar", "products"],
  ["/admin/toifalar", "categories"],
  ["/admin/sozlamalar", "settings"],
] as const;

export function AdminNav({ waiting }: { waiting: number }) {
  return <NavLinks current={usePathname()} waiting={waiting} />;
}

/** Without a current page it can be shown before the address is known. */
export function NavLinks({
  current,
  waiting = 0,
}: {
  current?: string;
  /** Receipts that nobody has checked yet. */
  waiting?: number;
}) {
  return (
    <nav className={styles.nav} aria-label={text.menu}>
      {PAGES.map(([href, name]) => (
        <Link
          key={href}
          href={href}
          aria-current={current?.startsWith(href) ? "page" : undefined}
        >
          <span className={styles.short}>{text.short[name]}</span>
          <span className={styles.wide}>{text[name]}</span>
          {name === "payments" && waiting > 0 && (
            <>
              <span className="count" aria-hidden="true">
                {waiting > 99 ? "99+" : waiting}
              </span>
              <span className="sr-only">, {text.waitingReceipts(waiting)}</span>
            </>
          )}
        </Link>
      ))}
    </nav>
  );
}
