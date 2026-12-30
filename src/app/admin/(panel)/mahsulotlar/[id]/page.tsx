import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import styles from "@/components/admin/admin.module.css";
import { idParam } from "@/components/admin/format";
import { ProductForm } from "@/components/admin/product-form";
import { Wait } from "@/components/admin/wait";
import { getDb } from "@/db/client";
import { messages } from "@/messages";
import { listAdminCategories } from "@/server/admin-categories";
import { getAdminProduct } from "@/server/admin-products";
import { requireAdmin } from "@/server/admin-session";

const text = messages.admin.product;

export const metadata: Metadata = { title: text.editTitle };

type Params = PageProps<"/admin/mahsulotlar/[id]">["params"];

export default function ProductPage({
  params,
}: PageProps<"/admin/mahsulotlar/[id]">) {
  return (
    <>
      <h1 className={`heading ${styles.title}`}>{text.editTitle}</h1>
      <Suspense fallback={<Wait />}>
        <Product params={params} />
      </Suspense>
    </>
  );
}

async function Product({ params }: { params: Params }) {
  await connection();
  await requireAdmin("/admin/kirish");
  const id = idParam((await params).id);
  if (id === undefined) notFound();
  const [product, categories] = await Promise.all([
    getAdminProduct(getDb(), id),
    listAdminCategories(getDb()),
  ]);
  if (!product) notFound();
  // Another product must not inherit what was typed for this one.
  return (
    <ProductForm key={product.id} product={product} categories={categories} />
  );
}
