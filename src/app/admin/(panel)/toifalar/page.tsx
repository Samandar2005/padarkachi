import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import styles from "@/components/admin/admin.module.css";
import { Categories } from "@/components/admin/categories";
import { Wait } from "@/components/admin/wait";
import { getDb } from "@/db/client";
import { messages } from "@/messages";
import { listAdminCategories } from "@/server/admin-categories";
import { requireAdmin } from "@/server/admin-session";

export const metadata: Metadata = { title: messages.admin.categories };

export default function CategoriesPage() {
  return (
    <>
      <h1 className={`heading ${styles.title}`}>{messages.admin.categories}</h1>
      <Suspense fallback={<Wait />}>
        <List />
      </Suspense>
    </>
  );
}

async function List() {
  await connection();
  await requireAdmin("/admin/kirish");
  return <Categories categories={await listAdminCategories(getDb())} />;
}
