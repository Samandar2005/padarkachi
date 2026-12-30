import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import styles from "@/components/admin/admin.module.css";
import { ProductForm } from "@/components/admin/product-form";
import { Wait } from "@/components/admin/wait";
import { getDb } from "@/db/client";
import { messages } from "@/messages";
import { listAdminCategories } from "@/server/admin-categories";
import { requireAdmin } from "@/server/admin-session";

const text = messages.admin.product;

export const metadata: Metadata = { title: text.newTitle };

export default function NewProductPage() {
  return (
    <>
      <h1 className={`heading ${styles.title}`}>{text.newTitle}</h1>
      <Suspense fallback={<Wait />}>
        <NewProduct />
      </Suspense>
    </>
  );
}

async function NewProduct() {
  await connection();
  await requireAdmin("/admin/kirish");
  const categories = await listAdminCategories(getDb());
  if (categories.length === 0) {
    return (
      <div className="empty">
        <p>{text.noCategories}</p>
        <Link href="/admin/toifalar" className="btn">
          {text.toCategories}
        </Link>
      </div>
    );
  }
  return <ProductForm product={null} categories={categories} />;
}
