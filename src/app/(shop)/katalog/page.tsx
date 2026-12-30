import type { Metadata } from "next";
import { Suspense } from "react";
import { CatalogView, CatalogWait } from "@/components/catalog/catalog-view";
import { messages } from "@/messages";

const text = messages.catalog.list;

export const metadata: Metadata = { title: text.title };

export default function CatalogPage({ searchParams }: PageProps<"/katalog">) {
  return (
    <div className="page inner">
      <h1 className="title">{text.title}</h1>
      <Suspense fallback={<CatalogWait />}>
        <CatalogView searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
