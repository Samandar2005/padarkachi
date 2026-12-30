import { and, asc, count, desc, eq, inArray, max, min, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import {
  categories,
  orderItems,
  productImages,
  products,
  productVariants,
} from "@/db/schema";
import type { AdminProduct, AdminProductPage } from "./admin-types";
import { firstImages, productMatches } from "./catalog";
import {
  invalidPaths,
  isId,
  rowId,
  singleLine,
  stripControls,
  type InvalidInput,
} from "./input";
import { fail, ok, type Result } from "./result";
import { pageNumber } from "./search";
import { insertWithSlug } from "./slug";
import { isUploaded } from "./uploads";

const PAGE_SIZE = 30;
const MAX_VARIANTS = 20;
const MAX_IMAGES = 8;
const MAX_PRICE = 1_000_000_000;
const MAX_STOCK = 100_000;

/** A full form in Cyrillic, with every limit below used up, is about 25 KB. */
export const MAX_PRODUCT_BYTES = 64 * 1024;

export async function listAdminProducts(
  db: Db,
  query: { search?: string; categoryId?: number; page?: number } = {},
): Promise<AdminProductPage> {
  const { categoryId } = query;
  // No category has such an id, so nothing is in it.
  if (categoryId !== undefined && !isId(categoryId)) {
    return { items: [], total: 0, page: 1, pageCount: 0 };
  }
  const where = and(
    categoryId === undefined ? undefined : eq(products.categoryId, categoryId),
    ...productMatches(query.search ?? ""),
  );

  const total = await db.$count(products, where);
  const pageCount = Math.ceil(total / PAGE_SIZE);
  // The last product of the last page may just have been deleted.
  const page = Math.min(pageNumber(query.page), Math.max(pageCount, 1));

  const offer = db
    .select({
      productId: productVariants.productId,
      minPrice: min(productVariants.price).as("offer_min_price"),
      maxPrice: max(productVariants.price).as("offer_max_price"),
      stock: sql<number>`sum(${productVariants.stock})::int`.as("offer_stock"),
    })
    .from(productVariants)
    .where(eq(productVariants.isActive, true))
    .groupBy(productVariants.productId)
    .as("offer");
  const rows = await db
    .select({
      id: products.id,
      name: products.name,
      categoryName: categories.name,
      isActive: products.isActive,
      isGiftBox: products.isGiftBox,
      minPrice: offer.minPrice,
      maxPrice: offer.maxPrice,
      stock: offer.stock,
    })
    .from(products)
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .leftJoin(offer, eq(offer.productId, products.id))
    .where(where)
    .orderBy(desc(products.createdAt), desc(products.id))
    .limit(PAGE_SIZE)
    .offset((page - 1) * PAGE_SIZE);

  const images = await firstImages(
    db,
    rows.map((row) => row.id),
  );
  return {
    items: rows.map((row) => {
      const image = images.get(row.id);
      return {
        ...row,
        stock: row.stock ?? 0,
        image: image ? { path: image.path } : null,
      };
    }),
    total,
    page,
    pageCount,
  };
}

export async function getAdminProduct(
  db: Db,
  id: number,
): Promise<AdminProduct | null> {
  if (!isId(id)) return null;
  const [product] = await db
    .select({
      id: products.id,
      slug: products.slug,
      categoryId: products.categoryId,
      name: products.name,
      description: products.description,
      isActive: products.isActive,
      isFeatured: products.isFeatured,
      inSetBuilder: products.inSetBuilder,
      isGiftBox: products.isGiftBox,
    })
    .from(products)
    .where(eq(products.id, id));
  if (!product) return null;

  const variants = await db
    .select({
      id: productVariants.id,
      label: productVariants.label,
      price: productVariants.price,
      oldPrice: productVariants.oldPrice,
      stock: productVariants.stock,
      isActive: productVariants.isActive,
    })
    .from(productVariants)
    .where(eq(productVariants.productId, id))
    .orderBy(asc(productVariants.sortOrder), asc(productVariants.id));
  const images = await db
    .select({ path: productImages.path })
    .from(productImages)
    .where(eq(productImages.productId, id))
    .orderBy(asc(productImages.sortOrder), asc(productImages.id));
  return { ...product, variants, images };
}

const stock = z.int().min(0).max(MAX_STOCK);

const variantInput = z
  .object({
    id: rowId.nullable(),
    label: singleLine(1, 60),
    price: z.int().min(1).max(MAX_PRICE),
    oldPrice: z.int().nullable(),
    stock,
    // Not limited like `stock`: a cancelled order can lift it above the limit.
    stockWas: z.int().min(0).nullable(),
    isActive: z.boolean(),
  })
  .refine(({ price, oldPrice }) => oldPrice === null || oldPrice > price, {
    path: ["oldPrice"],
  })
  .refine(({ id, stockWas }) => id === null || stockWas !== null, {
    path: ["stockWas"],
  });

const productInput = z
  .object({
    categoryId: rowId,
    name: singleLine(2, 120),
    description: z
      .string()
      .transform((value) => stripControls(value).trim())
      .pipe(z.string().max(3000)),
    isActive: z.boolean(),
    isFeatured: z.boolean(),
    inSetBuilder: z.boolean(),
    variants: z.array(variantInput).min(1).max(MAX_VARIANTS),
    images: z.array(z.object({ path: z.string().max(300) })).max(MAX_IMAGES),
  })
  // Without a price the shop would not show it, which looks like a fault.
  .refine(
    ({ isActive, variants }) =>
      !isActive || variants.some((variant) => variant.isActive),
    { path: ["variants"] },
  );

type ParsedProduct = z.infer<typeof productInput>;

export type SaveProductError =
  | InvalidInput
  | { code: "product_not_found" }
  | { code: "product_changed" }
  | { code: "stock_changed"; variants: { id: number; stock: number }[] };

/**
 * Creates a product (`id` is null) or replaces what the form shows.
 *
 * Locks: the product, its variants by id, then the category. An order locks
 * only variants, so it either comes before the edit or sees all of it.
 */
export async function saveProduct(
  db: Db,
  id: number | null,
  input: unknown,
): Promise<Result<{ id: number }, SaveProductError>> {
  if (id !== null && !isId(id)) return fail({ code: "product_not_found" });
  const parsed = productInput.safeParse(input);
  if (!parsed.success) return fail(invalidPaths(parsed.error));
  const data = parsed.data;

  return db.transaction(async (tx) => {
    let isGiftBox = false;
    if (id !== null) {
      const [product] = await tx
        .select({ isGiftBox: products.isGiftBox })
        .from(products)
        .where(eq(products.id, id))
        .for("no key update");
      if (!product) return fail({ code: "product_not_found" });
      isGiftBox = product.isGiftBox;
    }

    const problem = await checkVariants(tx, id, data.variants);
    if (problem) return fail(problem);

    const savedImages =
      id === null
        ? []
        : await tx
            .select({ path: productImages.path, alt: productImages.alt })
            .from(productImages)
            .where(eq(productImages.productId, id));
    const altByPath = new Map(savedImages.map(({ path, alt }) => [path, alt]));
    const fields = await badReferences(tx, data, altByPath);
    if (fields.length > 0) return fail({ code: "invalid_input", fields });

    const { categoryId, name, description, isActive } = data;
    const { isFeatured, inSetBuilder } = data;
    const values = { categoryId, name, description, isActive };
    let productId: number;
    if (id === null) {
      productId = await insertWithSlug(tx, products, name, (slug) =>
        tx
          .insert(products)
          .values({ ...values, isFeatured, inSetBuilder, slug })
          .onConflictDoNothing({ target: products.slug })
          .returning({ id: products.id }),
      );
    } else {
      productId = id;
      await tx
        .update(products)
        // The box is never listed or put into itself, so these say nothing.
        .set(isGiftBox ? values : { ...values, isFeatured, inSetBuilder })
        .where(eq(products.id, id));
    }

    await writeVariants(tx, productId, data.variants);

    await tx
      .delete(productImages)
      .where(eq(productImages.productId, productId));
    // The same photo chosen twice has the same path; it is shown once.
    const paths = [...new Set(data.images.map((image) => image.path))];
    if (paths.length > 0) {
      await tx.insert(productImages).values(
        paths.map((path, index) => ({
          productId,
          path,
          alt: altByPath.get(path) ?? "",
          sortOrder: index,
        })),
      );
    }
    return ok({ id: productId });
  });
}

/** Locks the saved variants and compares them with the ones in the form. */
async function checkVariants(
  tx: Db,
  productId: number | null,
  variants: ParsedProduct["variants"],
): Promise<Exclude<SaveProductError, InvalidInput> | null> {
  const saved =
    productId === null
      ? []
      : await tx
          .select({ id: productVariants.id, stock: productVariants.stock })
          .from(productVariants)
          .where(eq(productVariants.productId, productId))
          // The same lock order as in an order.
          .orderBy(asc(productVariants.id))
          .for("no key update");

  const sent = variants.filter((variant) => variant.id !== null);
  const sentById = new Map(sent.map((variant) => [variant.id, variant]));
  if (
    sent.length !== saved.length ||
    !saved.every((variant) => sentById.has(variant.id))
  ) {
    return { code: "product_changed" };
  }

  const changed = saved.filter((variant) => {
    const form = sentById.get(variant.id);
    return (
      form && form.stock !== form.stockWas && form.stockWas !== variant.stock
    );
  });
  return changed.length > 0
    ? { code: "stock_changed", variants: changed }
    : null;
}

/** The fields that name a category or a photo that does not exist. */
async function badReferences(
  tx: Db,
  { categoryId, images }: ParsedProduct,
  savedPaths: Map<string, string>,
): Promise<string[]> {
  const fields: string[] = [];
  // Keeps the category from being deleted before this commits.
  const [category] = await tx
    .select({ id: categories.id })
    .from(categories)
    .where(eq(categories.id, categoryId))
    .for("key share");
  if (!category) fields.push("categoryId");
  for (const [index, { path }] of images.entries()) {
    if (savedPaths.has(path) || (await isUploaded(path))) continue;
    fields.push(`images.${index}.path`);
  }
  return fields;
}

async function writeVariants(
  tx: Db,
  productId: number,
  variants: ParsedProduct["variants"],
) {
  for (const [sortOrder, variant] of variants.entries()) {
    const { id, label, price, oldPrice, isActive } = variant;
    const values = { label, price, oldPrice, isActive, sortOrder };
    if (id === null) {
      await tx
        .insert(productVariants)
        .values({ ...values, productId, stock: variant.stock });
    } else {
      await tx
        .update(productVariants)
        .set(
          // Untouched in the form: pieces sold in the meantime stay sold.
          variant.stock === variant.stockWas
            ? values
            : { ...values, stock: variant.stock },
        )
        .where(eq(productVariants.id, id));
    }
  }
}

export type DeleteProductError =
  | { code: "product_not_found" }
  | { code: "product_has_orders" }
  | { code: "gift_box_required" };

/**
 * Only for a product nobody has ordered: a cancelled order must find its
 * variants to put the pieces back. Uploaded files stay on disk, because another
 * product may show the same photo.
 */
export async function deleteProduct(
  db: Db,
  id: number,
): Promise<Result<{ id: number }, DeleteProductError>> {
  if (!isId(id)) return fail({ code: "product_not_found" });
  return db.transaction(async (tx) => {
    const [product] = await tx
      .select({ isGiftBox: products.isGiftBox })
      .from(products)
      .where(eq(products.id, id))
      .for("update");
    if (!product) return fail({ code: "product_not_found" });
    if (product.isGiftBox) return fail({ code: "gift_box_required" });

    // An order being placed holds these locks. Once they are ours, the next
    // query sees its items, and a later order no longer finds the variants.
    const variants = await tx
      .select({ id: productVariants.id })
      .from(productVariants)
      .where(eq(productVariants.productId, id))
      .orderBy(asc(productVariants.id))
      .for("update");
    if (variants.length > 0) {
      const [ordered] = await tx
        .select({ items: count() })
        .from(orderItems)
        .where(
          inArray(
            orderItems.variantId,
            variants.map((variant) => variant.id),
          ),
        );
      if (!ordered || ordered.items > 0) {
        return fail({ code: "product_has_orders" });
      }
    }

    await tx.delete(products).where(eq(products.id, id));
    return ok({ id });
  });
}
