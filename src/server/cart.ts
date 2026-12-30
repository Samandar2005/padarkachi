import { and, asc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import {
  categories,
  productImages,
  products,
  productVariants,
  storeSettings,
} from "@/db/schema";
import { MAX_CART_LINES, MAX_LINE_QUANTITY } from "@/lib/cart-limits";
import { invalidInput, rowId, type InvalidInput } from "./input";
import { fail, ok, type Result } from "./result";

export type CartItem = { variantId: number; quantity: number };

/**
 * Only ids and quantities are read; a price sent along is dropped. Lines with
 * the same variant are merged and come out ordered by variant id.
 */
export const cartItems = z
  .array(
    z.object({
      variantId: rowId,
      quantity: z.int().min(1).max(MAX_LINE_QUANTITY),
    }),
  )
  .min(1)
  .max(MAX_CART_LINES)
  .transform((items): CartItem[] => {
    const quantities = new Map<number, number>();
    for (const { variantId, quantity } of items) {
      quantities.set(variantId, (quantities.get(variantId) ?? 0) + quantity);
    }
    return [...quantities]
      .map(([variantId, quantity]) => ({ variantId, quantity }))
      .sort((a, b) => a.variantId - b.variantId);
  })
  .refine((items) =>
    items.every(({ quantity }) => quantity <= MAX_LINE_QUANTITY),
  );

type PricedItem = CartItem & {
  productSlug: string;
  productName: string;
  variantLabel: string;
  unitPrice: number;
  lineTotal: number;
};

export type CartLine =
  | (PricedItem & { problem: null })
  | (PricedItem & { problem: { code: "insufficient_stock"; available: number } })
  // Nothing about a hidden or deleted variant is told, not even its name.
  | (CartItem & { problem: { code: "unavailable" } });

export type LineProblem = NonNullable<CartLine["problem"]>;
export type Cart = {
  lines: CartLine[];
  /** Of all lines that have a price, including those short of stock. */
  total: number;
};

/** What the customer pays now: a price agreed by phone is not a part of it. */
export const withDelivery = (goods: number, deliveryPrice: number | null) =>
  goods + (deliveryPrice ?? 0);

/**
 * Everything that locks several variants goes by id, otherwise two
 * transactions could wait for each other.
 *
 * This is a query of its own on purpose. After waiting for an admin's edit, a
 * locking query sees the new variant but still the old row of a joined product,
 * so it would sell what has just been hidden. The next query sees everything.
 */
async function lockVariants(db: Db, items: CartItem[]) {
  await db
    .select({ id: productVariants.id })
    .from(productVariants)
    .where(
      inArray(
        productVariants.id,
        items.map((item) => item.variantId),
      ),
    )
    .orderBy(asc(productVariants.id))
    .for("no key update");
}

/**
 * Prices merged cart items from the database. With `lock`, the variant rows
 * stay locked until the transaction ends, so stock and price cannot change.
 */
export async function priceItems(
  db: Db,
  items: CartItem[],
  { lock = false } = {},
): Promise<Cart> {
  if (lock) await lockVariants(db, items);
  const rows = await db
    .select({
      variantId: productVariants.id,
      productSlug: products.slug,
      productName: products.name,
      variantLabel: productVariants.label,
      unitPrice: productVariants.price,
      stock: productVariants.stock,
    })
    .from(productVariants)
    .innerJoin(products, eq(products.id, productVariants.productId))
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .where(
      and(
        inArray(
          productVariants.id,
          items.map((item) => item.variantId),
        ),
        eq(productVariants.isActive, true),
        eq(products.isActive, true),
        eq(categories.isActive, true),
      ),
    );

  const byId = new Map(rows.map((row) => [row.variantId, row]));
  let total = 0;
  const lines = items.map((item): CartLine => {
    const row = byId.get(item.variantId);
    if (!row) return { ...item, problem: { code: "unavailable" } };

    const { stock, ...variant } = row;
    const lineTotal = variant.unitPrice * item.quantity;
    total += lineTotal;
    return {
      ...item,
      ...variant,
      lineTotal,
      problem:
        stock < item.quantity
          ? { code: "insufficient_stock", available: stock }
          : null,
    };
  });
  return { lines, total };
}

const quoteInput = z.object({ items: cartItems });

type CartImage = { path: string; alt: string };

/** A line without a price has no image either: nothing about it is told. */
export type QuotedLine =
  | (Extract<CartLine, PricedItem> & { image: CartImage | null })
  | Exclude<CartLine, PricedItem>;
export type CartQuote = {
  lines: QuotedLine[];
  /** 0 is free; null is agreed by phone. */
  deliveryPrice: number | null;
  /** With the delivery. */
  total: number;
};

async function imagesByVariant(db: Db, variantIds: number[]) {
  if (variantIds.length === 0) return new Map<number, CartImage>();
  const rows = await db
    .selectDistinctOn([productVariants.id], {
      variantId: productVariants.id,
      path: productImages.path,
      alt: productImages.alt,
    })
    .from(productVariants)
    .innerJoin(
      productImages,
      eq(productImages.productId, productVariants.productId),
    )
    .where(inArray(productVariants.id, variantIds))
    .orderBy(
      productVariants.id,
      asc(productImages.sortOrder),
      asc(productImages.id),
    );
  return new Map(rows.map(({ variantId, ...image }) => [variantId, image]));
}

/** Current names, prices and availability for the cart kept in the browser. */
export async function quoteCart(
  db: Db,
  input: unknown,
): Promise<Result<CartQuote, InvalidInput>> {
  const parsed = quoteInput.safeParse(input);
  if (!parsed.success) return fail(invalidInput(parsed.error));
  const { lines, total } = await priceItems(db, parsed.data.items);
  const priced = lines.filter((line) => "unitPrice" in line);
  const images = await imagesByVariant(
    db,
    priced.map((line) => line.variantId),
  );
  const [shop] = await db
    .select({ deliveryPrice: storeSettings.deliveryPrice })
    .from(storeSettings);
  const deliveryPrice = shop?.deliveryPrice ?? null;
  return ok({
    lines: lines.map((line) =>
      "unitPrice" in line
        ? { ...line, image: images.get(line.variantId) ?? null }
        : line,
    ),
    deliveryPrice,
    total: withDelivery(total, deliveryPrice),
  });
}
