import type { Metadata } from "next";
import styles from "@/components/admin/admin.module.css";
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
    </div>
  );
}
