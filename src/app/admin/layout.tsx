import type { Metadata } from "next";
import { Suspense } from "react";
import styles from "@/components/admin/admin.module.css";
import { AdminTelegramApp } from "@/components/admin/admin-telegram-app";
import { Toaster } from "@/components/shop/toaster";
import { messages } from "@/messages";
import "@/styles/shop.css";

export const metadata: Metadata = {
  title: {
    default: messages.admin.title,
    template: `%s | ${messages.meta.title}`,
  },
  robots: { index: false, follow: false },
};

export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <div data-surface="paper" className={styles.root}>
      {children}
      <Toaster />
      {/* It asks for the address, which no prerendered page knows. */}
      <Suspense>
        <AdminTelegramApp />
      </Suspense>
    </div>
  );
}
