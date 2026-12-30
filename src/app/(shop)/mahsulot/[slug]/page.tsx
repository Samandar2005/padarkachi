import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { cache, Suspense } from "react";
import {
  ProductView,
  ProductWait,
  RelatedProducts,
} from "@/components/catalog/product-view";
import { getDb } from "@/db/client";
import { typo } from "@/lib/text";
import { getProductBySlug } from "@/server/catalog";

/** Once per request, for the page and its metadata. */
const loadProduct = cache(async (slug: string) => {
  await connection();
  return getProductBySlug(getDb(), slug);
});

export async function generateMetadata({
  params,
}: PageProps<"/mahsulot/[slug]">): Promise<Metadata> {
  const product = await loadProduct((await params).slug);
  if (!product) notFound();
  const title = typo(product.name);
  const description = typo(product.description) || undefined;
  const photo = product.images[0]?.path;
  return {
    title,
    description,
    openGraph: {
      title,
      description,
      images: photo && !photo.endsWith(".svg") ? [photo] : undefined,
    },
  };
}

export default function ProductPage({
  params,
}: PageProps<"/mahsulot/[slug]">) {
  return (
    <div className="page inner">
      <Suspense fallback={<ProductWait />}>
        <Product params={params} />
      </Suspense>
    </div>
  );
}

async function Product({
  params,
}: {
  params: PageProps<"/mahsulot/[slug]">["params"];
}) {
  const product = await loadProduct((await params).slug);
  if (!product) notFound();
  return (
    <>
      <ProductView product={product} />
      <Suspense>
        <RelatedProducts
          categorySlug={product.category.slug}
          except={product.slug}
        />
      </Suspense>
    </>
  );
}
