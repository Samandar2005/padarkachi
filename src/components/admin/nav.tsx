"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { messages } from "@/messages";
import styles from "./admin.module.css";

const text = messages.admin;

const PAGES = [
  ["/admin/buyurtmalar", text.orders],
  ["/admin/mahsulotlar", text.products],
  ["/admin/toifalar", text.categories],
  ["/admin/sozlamalar", text.settings],
] as const;

export function AdminNav() {
  return <NavLinks current={usePathname()} />;
}

/** Without a current page it can be shown before the address is known. */
export function NavLinks({ current }: { current?: string }) {
  return (
    <nav className={styles.nav} aria-label={text.menu}>
      {PAGES.map(([href, name]) => (
        <Link
          key={href}
          href={href}
          aria-current={current?.startsWith(href) ? "page" : undefined}
        >
          {name}
        </Link>
      ))}
    </nav>
  );
}
