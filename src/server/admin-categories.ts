import { asc, count, eq, max, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { categories, products } from "@/db/schema";
import type { AdminCategory } from "./admin-types";
import {
  invalidPaths,
  isId,
  rowId,
  singleLine,
  type InvalidInput,
} from "./input";
import { fail, ok, type Result } from "./result";
import { insertWithSlug } from "./slug";

export async function listAdminCategories(db: Db): Promise<AdminCategory[]> {
  return db
    .select({
      id: categories.id,
      name: categories.name,
      sortOrder: categories.sortOrder,
      isActive: categories.isActive,
      productCount: count(products.id),
    })
    .from(categories)
    .leftJoin(products, eq(products.categoryId, categories.id))
    .groupBy(categories.id)
    .orderBy(asc(categories.sortOrder), asc(categories.id));
}

/**
 * Adding, deleting and ordering go one after another: each depends on the whole
 * list. Taken first and held until the transaction ends.
 */
const lockList = (tx: Db) =>
  tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended('category-list', 0))`,
  );

const categoryInput = z.object({
  name: singleLine(2, 60),
  isActive: z.boolean(),
});

/** Creates a category at the end of the list (`id` is null) or changes one. */
export async function saveCategory(
  db: Db,
  id: number | null,
  input: unknown,
): Promise<
  Result<{ id: number }, InvalidInput | { code: "category_not_found" }>
> {
  if (id !== null && !isId(id)) return fail({ code: "category_not_found" });
  const parsed = categoryInput.safeParse(input);
  if (!parsed.success) return fail(invalidPaths(parsed.error));
  const values = parsed.data;

  if (id !== null) {
    // The slug stays: links use it, and the home page knows some by name.
    const [updated] = await db
      .update(categories)
      .set(values)
      .where(eq(categories.id, id))
      .returning({ id: categories.id });
    return updated ? ok(updated) : fail({ code: "category_not_found" });
  }

  return db.transaction(async (tx) => {
    await lockList(tx);
    const [last] = await tx
      .select({ sortOrder: max(categories.sortOrder) })
      .from(categories);
    const sortOrder = (last?.sortOrder ?? -1) + 1;
    const createdId = await insertWithSlug(
      tx,
      categories,
      values.name,
      (slug) =>
        tx
          .insert(categories)
          .values({ ...values, slug, sortOrder })
          .onConflictDoNothing({ target: categories.slug })
          .returning({ id: categories.id }),
    );
    return ok({ id: createdId });
  });
}

const orderInput = z.object({
  ids: z
    .array(rowId)
    .max(1000)
    .refine((ids) => new Set(ids).size === ids.length),
});

export async function orderCategories(
  db: Db,
  input: unknown,
): Promise<
  Result<{ status: "ok" }, InvalidInput | { code: "categories_changed" }>
> {
  const parsed = orderInput.safeParse(input);
  if (!parsed.success) return fail(invalidPaths(parsed.error));
  const { ids } = parsed.data;

  return db.transaction(async (tx) => {
    await lockList(tx);
    const saved = await tx.select({ id: categories.id }).from(categories);
    const known = new Set(saved.map((category) => category.id));
    if (ids.length !== known.size || !ids.every((id) => known.has(id))) {
      return fail({ code: "categories_changed" });
    }
    for (const [sortOrder, id] of ids.entries()) {
      await tx
        .update(categories)
        .set({ sortOrder })
        .where(eq(categories.id, id));
    }
    return ok({ status: "ok" as const });
  });
}

/** Only an empty category; hidden products count too. */
export async function deleteCategory(
  db: Db,
  id: number,
): Promise<
  Result<
    { id: number },
    { code: "category_not_found" } | { code: "category_not_empty" }
  >
> {
  if (!isId(id)) return fail({ code: "category_not_found" });
  return db.transaction(async (tx) => {
    await lockList(tx);
    // Waits for a product that is being saved into this category.
    const [category] = await tx
      .select({ id: categories.id })
      .from(categories)
      .where(eq(categories.id, id))
      .for("update");
    if (!category) return fail({ code: "category_not_found" });
    if ((await tx.$count(products, eq(products.categoryId, id))) > 0) {
      return fail({ code: "category_not_empty" });
    }
    await tx.delete(categories).where(eq(categories.id, id));
    return ok({ id });
  });
}
