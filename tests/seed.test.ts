import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as schema from "@/db/schema";
import { seed } from "@/db/seed";
import { withRollback, type TestDb } from "./test-db";

afterEach(async () => {
  vi.unstubAllEnvs();
  // Every test must start from a database without seeded rows.
  await withRollback(async (db) => {
    expect(await db.$count(schema.products)).toBe(0);
  });
});

async function snapshot(db: TestDb) {
  return {
    categories: await db
      .select()
      .from(schema.categories)
      .orderBy(schema.categories.id),
    products: await db
      .select()
      .from(schema.products)
      .orderBy(schema.products.id),
    variants: await db
      .select()
      .from(schema.productVariants)
      .orderBy(schema.productVariants.id),
    images: await db
      .select()
      .from(schema.productImages)
      .orderBy(schema.productImages.id),
    settings: await db.select().from(schema.storeSettings),
  };
}

describe("seed", () => {
  it("covers the cases the shop has to show", () =>
    withRollback(async (db) => {
      await seed(db);
      const { categories, products, variants, images, settings } =
        await snapshot(db);

      expect(categories.map((row) => row.name)).toEqual([
        "Gullar",
        "Atirlar",
        "Kosmetika",
        "Shokoladlar",
        "Kichik sovg'alar",
        "Texnika",
        "Qadoq",
      ]);
      expect(products).toHaveLength(18);
      expect(images).toHaveLength(18);
      expect(products.filter((row) => row.isGiftBox)).toHaveLength(1);
      expect(variants.length).toBeGreaterThan(products.length);
      expect(products.filter((row) => !row.isActive)).toHaveLength(1);
      expect(variants.filter((row) => row.stock === 0)).toHaveLength(1);
      expect(variants.filter((row) => row.oldPrice !== null)).toHaveLength(1);
      expect(settings[0]?.address).toBeNull();
      expect(settings[0]?.workingHours?.mon).toEqual({
        open: "09:00",
        close: "21:00",
      });
      expect(await db.$count(schema.admins)).toBe(0);
    }));

  it("changes nothing when it runs again", () =>
    withRollback(async (db) => {
      await seed(db);
      const before = await snapshot(db);
      await seed(db);
      expect(await snapshot(db)).toEqual(before);
    }));

  it("does not overwrite edited data", () =>
    withRollback(async (db) => {
      await seed(db);
      await db
        .update(schema.products)
        .set({ name: "Tahrirlangan" })
        .where(eq(schema.products.slug, "gulli-atir"));
      await db.update(schema.storeSettings).set({ phone: "+998901234567" });
      const edited = await snapshot(db);
      await seed(db);
      expect(await snapshot(db)).toEqual(edited);
    }));

  it("refuses to run in production", () =>
    withRollback(async (db) => {
      vi.stubEnv("NODE_ENV", "production");
      await expect(seed(db)).rejects.toThrow("NODE_ENV=production");
      expect(await db.$count(schema.products)).toBe(0);
    }));
});
