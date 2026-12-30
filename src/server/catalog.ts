import {
  and,
  asc,
  count,
  desc,
  eq,
  exists,
  gt,
  inArray,
  lte,
  min,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import type { Db } from "@/db/client";
import {
  categories,
  productImages,
  products,
  productVariants,
} from "@/db/schema";

// Everything here is public: a hidden category, product or variant must not
// appear. A product without an active variant has no price, so it is hidden too.

export type ProductSort = "newest" | "price_asc" | "price_desc";

export type ProductQuery = {
  categorySlug?: string;
  search?: string;
  sort?: ProductSort;
  /** Compared with the price of the cheapest variant. */
  maxPrice?: number;
  /** Starts at 1. */
  page?: number;
  pageSize?: number;
};

export type ProductCard = {
  slug: string;
  name: string;
  category: { slug: string; name: string };
  /** Of the cheapest variant. */
  price: number;
  oldPrice: number | null;
  hasSeveralPrices: boolean;
  /** Set when there is nothing to choose, so a card can put it in the cart. */
  onlyVariant: { id: number; label: string } | null;
  inStock: boolean;
  image: { path: string; alt: string } | null;
};

export type ProductPage = {
  items: ProductCard[];
  total: number;
  page: number;
  pageCount: number;
};

const DEFAULT_PAGE_SIZE = 24;
const MAX_PAGE_SIZE = 60;
const MAX_PAGE = 10_000;
const MAX_SEARCH_LENGTH = 100;

/** Characters people type for the apostrophe in o' and g'. */
const APOSTROPHES = "'’‘ʻʼ`´′";

const visibleProduct = and(
  eq(categories.isActive, true),
  eq(products.isActive, true),
);

/** The gift box is bought through the set builder, so no list shows it. */
const listedProduct = and(visibleProduct, eq(products.isGiftBox, false));

/** PostgreSQL refuses a NUL, which a crafted URL can contain. */
const withoutNul = (value: string) => value.replaceAll("\0", "");

function clampInteger(
  value: number | undefined,
  fallback: number,
  max: number,
): number {
  if (value === undefined || !Number.isFinite(value)) return fallback;
  return Math.min(Math.max(Math.trunc(value), 1), max);
}

/** Case and apostrophes do not matter, so "bo’yoq", "Bo'yoq" and "boyoq" match. */
const searchable = (text: SQL) => sql`lower(translate(${text}, ${APOSTROPHES}, ''))`;

/** Every word must occur in the name or the description. */
function searchConditions(search: string): SQL[] {
  const text = searchable(sql`${products.name} || ' ' || ${products.description}`);
  return withoutNul(search)
    .slice(0, MAX_SEARCH_LENGTH)
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => {
      const pattern = `%${word.replace(/[\\%_]/g, "\\$&")}%`;
      return sql`${text} like ${searchable(sql`${pattern}::text`)}`;
    });
}

/** Only categories that have something to show. */
export async function listCategories(
  db: Db,
): Promise<{ slug: string; name: string }[]> {
  return db
    .select({ slug: categories.slug, name: categories.name })
    .from(categories)
    .where(
      exists(
        db
          .select({ one: sql`1` })
          .from(products)
          .innerJoin(
            productVariants,
            and(
              eq(productVariants.productId, products.id),
              eq(productVariants.isActive, true),
            ),
          )
          .where(and(eq(products.categoryId, categories.id), listedProduct)),
      ),
    )
    .orderBy(asc(categories.sortOrder), asc(categories.id));
}

export async function listProducts(
  db: Db,
  query: ProductQuery = {},
): Promise<ProductPage> {
  const page = clampInteger(query.page, 1, MAX_PAGE);
  const pageSize = clampInteger(
    query.pageSize,
    DEFAULT_PAGE_SIZE,
    MAX_PAGE_SIZE,
  );

  const offer = db
    .select({
      productId: productVariants.productId,
      price: min(productVariants.price).as("offer_price"),
      oldPrice: sql<number | null>`(array_agg(${productVariants.oldPrice}
        order by ${productVariants.price}, ${productVariants.sortOrder}, ${productVariants.id}))[1]`
        .mapWith(productVariants.oldPrice)
        .as("offer_old_price"),
      hasSeveralPrices:
        sql<boolean>`min(${productVariants.price}) < max(${productVariants.price})`.as(
          "offer_has_several_prices",
        ),
      variantCount: count().as("offer_variant_count"),
      firstVariantId: min(productVariants.id).as("offer_first_variant_id"),
      firstVariantLabel: min(productVariants.label).as("offer_first_label"),
      inStock: sql<boolean>`bool_or(${productVariants.stock} > 0)`.as(
        "offer_in_stock",
      ),
    })
    .from(productVariants)
    .where(eq(productVariants.isActive, true))
    .groupBy(productVariants.productId)
    .as("offer");

  const where = and(
    listedProduct,
    query.categorySlug === undefined
      ? undefined
      : eq(categories.slug, withoutNul(query.categorySlug)),
    query.maxPrice === undefined || !Number.isSafeInteger(query.maxPrice)
      ? undefined
      : lte(offer.price, query.maxPrice),
    ...searchConditions(query.search ?? ""),
  );

  const order = {
    // What cannot be bought now comes last.
    newest: [desc(offer.inStock), desc(products.createdAt), desc(products.id)],
    price_asc: [asc(offer.price), desc(products.id)],
    price_desc: [desc(offer.price), desc(products.id)],
  }[query.sort ?? "newest"];

  const [totalRow] = await db
    .select({ total: count() })
    .from(products)
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .innerJoin(offer, eq(offer.productId, products.id))
    .where(where);
  const total = totalRow?.total ?? 0;

  const rows = await db
    .select({
      id: products.id,
      slug: products.slug,
      name: products.name,
      category: { slug: categories.slug, name: categories.name },
      price: offer.price,
      oldPrice: offer.oldPrice,
      hasSeveralPrices: offer.hasSeveralPrices,
      variantCount: offer.variantCount,
      firstVariantId: offer.firstVariantId,
      firstVariantLabel: offer.firstVariantLabel,
      inStock: offer.inStock,
    })
    .from(products)
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .innerJoin(offer, eq(offer.productId, products.id))
    .where(where)
    .orderBy(...order)
    .limit(pageSize)
    .offset((page - 1) * pageSize);

  const images = await firstImages(
    db,
    rows.map((row) => row.id),
  );

  return {
    items: rows.map((row) => {
      const { id, price, firstVariantId, firstVariantLabel } = row;
      // min() is typed as nullable, but a group always has a row.
      if (price === null || firstVariantId === null || firstVariantLabel === null) {
        throw new Error(`Product ${id} has no price`);
      }
      return {
        slug: row.slug,
        name: row.name,
        category: row.category,
        price,
        oldPrice: row.oldPrice,
        hasSeveralPrices: row.hasSeveralPrices,
        onlyVariant:
          row.variantCount === 1
            ? { id: firstVariantId, label: firstVariantLabel }
            : null,
        inStock: row.inStock,
        image: images.get(id) ?? null,
      };
    }),
    total,
    page,
    pageCount: Math.ceil(total / pageSize),
  };
}

async function firstImages(db: Db, productIds: number[]) {
  if (productIds.length === 0) return new Map<number, never>();
  const rows = await db
    .selectDistinctOn([productImages.productId], {
      productId: productImages.productId,
      path: productImages.path,
      alt: productImages.alt,
    })
    .from(productImages)
    .where(inArray(productImages.productId, productIds))
    .orderBy(
      productImages.productId,
      asc(productImages.sortOrder),
      asc(productImages.id),
    );
  return new Map(rows.map(({ productId, ...image }) => [productId, image]));
}

export type ProductDetails = {
  slug: string;
  name: string;
  description: string;
  category: { slug: string; name: string };
  variants: {
    id: number;
    label: string;
    price: number;
    oldPrice: number | null;
    stock: number;
  }[];
  images: { path: string; alt: string }[];
};

export async function getProductBySlug(
  db: Db,
  slug: string,
): Promise<ProductDetails | null> {
  const [product] = await db
    .select({
      id: products.id,
      slug: products.slug,
      name: products.name,
      description: products.description,
      category: { slug: categories.slug, name: categories.name },
    })
    .from(products)
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .where(and(visibleProduct, eq(products.slug, withoutNul(slug))));
  if (!product) return null;

  const { id, ...details } = product;
  const variants = await db
    .select({
      id: productVariants.id,
      label: productVariants.label,
      price: productVariants.price,
      oldPrice: productVariants.oldPrice,
      stock: productVariants.stock,
    })
    .from(productVariants)
    .where(
      and(eq(productVariants.productId, id), eq(productVariants.isActive, true)),
    )
    .orderBy(asc(productVariants.sortOrder), asc(productVariants.id));
  if (variants.length === 0) return null;

  const images = await db
    .select({ path: productImages.path, alt: productImages.alt })
    .from(productImages)
    .where(eq(productImages.productId, id))
    .orderBy(asc(productImages.sortOrder), asc(productImages.id));

  return { ...details, variants, images };
}

export type SetVariant = {
  id: number;
  label: string;
  price: number;
};

export type SetProduct = {
  slug: string;
  name: string;
  image: { path: string; alt: string } | null;
  /** Only variants in stock, at least one. */
  variants: SetVariant[];
};

export type SetBuilderData = {
  categories: { slug: string; name: string; products: SetProduct[] }[];
  /** Null when the shop has no box in stock; a set is then sold without one. */
  box: SetVariant | null;
};

const MAX_SET_PRODUCTS_PER_CATEGORY = 24;

/** What can go into the box right now, featured products first. */
export async function getSetBuilderData(db: Db): Promise<SetBuilderData> {
  const rows = await db
    .select({
      productId: products.id,
      slug: products.slug,
      name: products.name,
      category: { slug: categories.slug, name: categories.name },
      isGiftBox: products.isGiftBox,
      variant: {
        id: productVariants.id,
        label: productVariants.label,
        price: productVariants.price,
      },
    })
    .from(productVariants)
    .innerJoin(products, eq(products.id, productVariants.productId))
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .where(
      and(
        visibleProduct,
        eq(productVariants.isActive, true),
        gt(productVariants.stock, 0),
        or(eq(products.inSetBuilder, true), eq(products.isGiftBox, true)),
      ),
    )
    .orderBy(
      asc(categories.sortOrder),
      asc(categories.id),
      desc(products.isFeatured),
      desc(products.createdAt),
      desc(products.id),
      asc(productVariants.sortOrder),
      asc(productVariants.id),
    );

  const images = await firstImages(db, [
    ...new Set(rows.map((row) => row.productId)),
  ]);
  const byCategory = Map.groupBy(
    rows.filter((row) => !row.isGiftBox),
    (row) => row.category.slug,
  );
  return {
    categories: [...byCategory].map(([slug, categoryRows]) => ({
      slug,
      name: categoryRows[0]?.category.name ?? "",
      products: [...Map.groupBy(categoryRows, (row) => row.productId)]
        .slice(0, MAX_SET_PRODUCTS_PER_CATEGORY)
        .map(([productId, variantRows]) => ({
          slug: variantRows[0]?.slug ?? "",
          name: variantRows[0]?.name ?? "",
          image: images.get(productId) ?? null,
          variants: variantRows.map((row) => row.variant),
        })),
    })),
    box: rows.find((row) => row.isGiftBox)?.variant ?? null,
  };
}
