import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import * as schema from "@/db/schema";
import { seed } from "@/db/seed";
import { quoteCart } from "@/server/cart";
import {
  getProductBySlug,
  getSetBuilderData,
  listCategories,
  listProducts,
} from "@/server/catalog";
import { addProduct, addVariant } from "./fixtures";
import { withRollback, type TestDb } from "./test-db";

const search = async (db: TestDb, text: string) =>
  (await listProducts(db, { search: text })).items
    .map((item) => item.name)
    .sort();

describe("categories", () => {
  it("lists those with something to show, in order", () =>
    withRollback(async (db) => {
      const add = async (
        slug: string,
        sortOrder: number,
        values: Parameters<typeof addProduct>[1] = {},
      ) => {
        const { category } = await addProduct(db, values);
        await db
          .update(schema.categories)
          .set({ slug, name: slug.toUpperCase(), sortOrder })
          .where(eq(schema.categories.id, category.id));
      };
      await add("b", 2);
      await add("a", 1);
      await add("hidden", 0, { categoryActive: false });
      await add("hidden-product", 0, { isActive: false });
      await add("hidden-variant", 0, { variants: [{ isActive: false }] });
      await add("box", 0, { isGiftBox: true });
      await db.insert(schema.categories).values({ slug: "empty", name: "E" });
      expect(await listCategories(db)).toEqual([
        { slug: "a", name: "A" },
        { slug: "b", name: "B" },
      ]);
    }));
});

describe("product list", () => {
  it("shows the cheapest active variant", () =>
    withRollback(async (db) => {
      const { product, category } = await addProduct(db, {
        variants: [
          { price: 300, stock: 1 },
          { price: 200, oldPrice: 250, stock: 0 },
          { price: 100, isActive: false },
        ],
      });
      await db.insert(schema.productImages).values([
        { productId: product.id, path: "/2.svg", sortOrder: 2 },
        { productId: product.id, path: "/1.svg", sortOrder: 1 },
      ]);
      expect(await listProducts(db)).toEqual({
        items: [
          {
            slug: product.slug,
            name: "Test gul",
            category: { slug: category.slug, name: "Test" },
            price: 200,
            oldPrice: 250,
            hasSeveralPrices: true,
            onlyVariant: null,
            inStock: true,
            image: { path: "/1.svg", alt: "" },
          },
        ],
        total: 1,
        page: 1,
        pageCount: 1,
      });
    }));

  it("filters by category, sorts and paginates the seeded catalog", () =>
    withRollback(async (db) => {
      await seed(db);
      const cosmetics = await listProducts(db, {
        categorySlug: "kosmetika",
        sort: "price_asc",
      });
      expect(cosmetics.items.map((item) => item.price)).toEqual([
        65_000, 95_000, 110_000, 275_000,
      ]);

      const pages = await Promise.all(
        [1, 2, 3, 4].map((page) =>
          listProducts(db, { sort: "price_desc", page, pageSize: 6 }),
        ),
      );
      // Sixteen, because one of the seventeen seeded products is hidden.
      expect(pages.map((page) => page.items.length)).toEqual([6, 6, 4, 0]);
      expect(pages.every((page) => page.total === 16)).toBe(true);
      expect(pages[0]?.pageCount).toBe(3);
      const prices = pages.flatMap((page) => page.items.map((i) => i.price));
      expect(prices).toEqual(prices.toSorted((a, b) => b - a));

      expect((await listProducts(db, { categorySlug: "yoq" })).total).toBe(0);
    }));

  it("keeps to the highest price", () =>
    withRollback(async (db) => {
      await seed(db);
      const prices = async (maxPrice: number) =>
        (await listProducts(db, { maxPrice, sort: "price_asc" })).items.map(
          (item) => item.price,
        );
      // The gift box costs 45 000 and must not show up.
      expect(await prices(64_999)).toEqual([]);
      expect(await prices(95_000)).toEqual([65_000, 95_000, 95_000]);
      expect(await prices(NaN)).toHaveLength(16);
    }));

  it("names the variant when there is only one", () =>
    withRollback(async (db) => {
      const { variants } = await addProduct(db, {
        variants: [{ label: "75 ml" }, { label: "Yashirin", isActive: false }],
      });
      expect((await listProducts(db)).items[0]?.onlyVariant).toEqual({
        id: variants[0]?.id,
        label: "75 ml",
      });
    }));

  it("puts the newest first and what is sold out last", () =>
    withRollback(async (db) => {
      await addProduct(db, {
        name: "Sold out",
        createdAt: new Date("2026-04-01"),
        variants: [{ stock: 0 }],
      });
      await addProduct(db, { name: "Old", createdAt: new Date("2026-01-01") });
      await addProduct(db, { name: "New", createdAt: new Date("2026-03-01") });
      await addProduct(db, { name: "Mid", createdAt: new Date("2026-02-01") });
      const { items } = await listProducts(db);
      expect(items.map((item) => item.name)).toEqual([
        "New",
        "Mid",
        "Old",
        "Sold out",
      ]);
    }));

  it.each([NaN, -5, 0, 1.5, Infinity, 1e300])("survives page %d", (page) =>
    withRollback(async (db) => {
      await addProduct(db);
      const result = await listProducts(db, { page, pageSize: page });
      expect(result.total).toBe(1);
    }),
  );
});

describe("search", () => {
  it("treats %, _ and backslash literally", () =>
    withRollback(async (db) => {
      await addProduct(db, { name: "Chegirma 50% bor" });
      await addProduct(db, { name: "Chegirma 50 bor" });
      await addProduct(db, { name: "Kod a_b" });
      await addProduct(db, { name: "Kod axb" });
      await addProduct(db, { name: String.raw`Yo\l` });
      expect(await search(db, "50%")).toEqual(["Chegirma 50% bor"]);
      expect(await search(db, "%")).toEqual(["Chegirma 50% bor"]);
      expect(await search(db, "a_b")).toEqual(["Kod a_b"]);
      expect(await search(db, "\\")).toEqual([String.raw`Yo\l`]);
    }));

  it("matches every apostrophe with every other, in any case", () =>
    withRollback(async (db) => {
      const apostrophes = ["'", "’", "‘", "ʻ", "ʼ", "`"];
      const names = apostrophes.map((mark) => `Lab bo${mark}yog${mark}i`);
      for (const name of names) await addProduct(db, { name });
      for (const mark of apostrophes) {
        expect(await search(db, `BO${mark}YOG${mark}I`)).toEqual(names.sort());
      }
      expect(await search(db, "boyogi")).toEqual(names.sort());
    }));

  it("needs every word, in the name or the description", () =>
    withRollback(async (db) => {
      await addProduct(db, { name: "Qizil atirgul", description: "Katta" });
      await addProduct(db, { name: "Oq atirgul", description: "Kichik" });
      expect(await search(db, "  katta   atirgul ")).toEqual(["Qizil atirgul"]);
      expect(await search(db, "katta oq")).toEqual([]);
      expect(await search(db, "\0")).toHaveLength(2);
    }));
});

describe("hidden products", () => {
  it.each([
    ["an inactive category", { categoryActive: false }],
    ["an inactive product", { isActive: false }],
    ["only inactive variants", { variants: [{ isActive: false }] }],
  ])("leaks nothing from %s", (_name, values) =>
    withRollback(async (db) => {
      const { product, category, variants } = await addProduct(db, values);
      expect((await listProducts(db)).total).toBe(0);
      expect(
        (await listProducts(db, { categorySlug: category.slug })).total,
      ).toBe(0);
      expect(await search(db, "Test gul")).toEqual([]);
      expect(await getProductBySlug(db, product.slug)).toBeNull();

      const items = [{ variantId: variants[0]?.id, quantity: 1 }];
      expect(await quoteCart(db, { items })).toEqual({
        ok: true,
        value: {
          lines: [{ ...items[0], problem: { code: "unavailable" } }],
          deliveryPrice: null,
          total: 0,
        },
      });
    }),
  );
});

describe("set builder", () => {
  it("offers what fits the box and is in stock", () =>
    withRollback(async (db) => {
      await seed(db);
      const { categories, box } = await getSetBuilderData(db);
      expect(categories.map((c) => [c.slug, c.products.length])).toEqual([
        ["gullar", 3],
        ["atirlar", 3],
        ["kosmetika", 3],
        ["shokoladlar", 2],
        ["kichik-sovgalar", 2],
        ["texnika", 1],
      ]);
      expect(categories[0]?.products[0]).toMatchObject({
        slug: "qizil-atirgullar-guldastasi",
        image: { path: "/namuna/qizil-atirgullar-guldastasi.webp" },
        variants: [{ label: "11 dona" }, { label: "25 dona" }, { label: "51 dona" }],
      });
      expect(box).toMatchObject({ price: 45_000 });
    }));

  it("leaves out sold-out variants, and the box when none is left", () =>
    withRollback(async (db) => {
      await addProduct(db, { variants: [{ stock: 0 }] });
      const { variants } = await addProduct(db, {
        variants: [{ stock: 0 }, { label: "Bor", price: 200, stock: 1 }],
      });
      await addProduct(db, { isGiftBox: true, variants: [{ stock: 0 }] });
      const { categories, box } = await getSetBuilderData(db);
      expect(categories.flatMap((c) => c.products)).toMatchObject([
        { variants: [{ id: variants[1]?.id, label: "Bor", price: 200 }] },
      ]);
      expect(box).toBeNull();
    }));

  it("allows a single gift box", () =>
    withRollback(async (db) => {
      await addProduct(db, { isGiftBox: true });
      await expect(addProduct(db, { isGiftBox: true })).rejects.toThrow();
    }));
});

describe("product page", () => {
  it("returns active variants and images in order", () =>
    withRollback(async (db) => {
      const { product, category, variants } = await addProduct(db, {
        description: "Tavsif",
        variants: [
          { label: "Katta", sortOrder: 2, price: 200 },
          { label: "Yashirin", isActive: false },
          { label: "Kichik", sortOrder: 1, price: 100, oldPrice: 150 },
        ],
      });
      await db
        .insert(schema.productImages)
        .values({ productId: product.id, path: "/1.svg", alt: "Gul" });
      expect(await getProductBySlug(db, product.slug)).toEqual({
        slug: product.slug,
        name: "Test gul",
        description: "Tavsif",
        category: { slug: category.slug, name: "Test" },
        variants: [
          {
            id: variants[2]?.id,
            label: "Kichik",
            price: 100,
            oldPrice: 150,
            stock: 5,
          },
          {
            id: variants[0]?.id,
            label: "Katta",
            price: 200,
            oldPrice: null,
            stock: 5,
          },
        ],
        images: [{ path: "/1.svg", alt: "Gul" }],
      });
      expect(await getProductBySlug(db, "yoq\0")).toBeNull();
    }));
});

describe("cart quote", () => {
  it("prices lines from the database and ignores a sent price", () =>
    withRollback(async (db) => {
      const { product, variants } = await addProduct(db, {
        variants: [
          { price: 100, stock: 5 },
          { price: 1_000, stock: 1, label: "Katta" },
        ],
      });
      const [small, large] = variants;
      await db.insert(schema.productImages).values([
        { productId: product.id, path: "/2.svg", sortOrder: 2 },
        { productId: product.id, path: "/1.svg", sortOrder: 1 },
      ]);
      const result = await quoteCart(db, {
        items: [
          { variantId: large?.id, quantity: 2 },
          // The same variant twice becomes one line.
          { variantId: small?.id, quantity: 1, price: 1, unitPrice: 1 },
          { variantId: small?.id, quantity: 2 },
        ],
        total: 1,
      });
      const common = {
        productSlug: product.slug,
        productName: "Test gul",
        image: { path: "/1.svg", alt: "" },
      };
      expect(result).toEqual({
        ok: true,
        value: {
          lines: [
            {
              ...common,
              variantId: small?.id,
              quantity: 3,
              variantLabel: "Standart",
              unitPrice: 100,
              lineTotal: 300,
              problem: null,
            },
            {
              ...common,
              variantId: large?.id,
              quantity: 2,
              variantLabel: "Katta",
              unitPrice: 1_000,
              lineTotal: 2_000,
              problem: { code: "insufficient_stock", available: 1 },
            },
          ],
          deliveryPrice: null,
          total: 2_300,
        },
      });

      await db
        .update(schema.productVariants)
        .set({ price: 150 })
        .where(eq(schema.productVariants.id, small?.id ?? 0));
      expect(
        await quoteCart(db, { items: [{ variantId: small?.id, quantity: 1 }] }),
      ).toMatchObject({ value: { total: 150 } });
    }));

  it("adds the price of the delivery", () =>
    withRollback(async (db) => {
      const { id: variantId } = await addVariant(db);
      const input = { items: [{ variantId, quantity: 1 }] };
      for (const [deliveryPrice, total] of [
        [25_000, 125_000],
        [0, 100_000],
        [null, 100_000],
      ] as const) {
        await db.update(schema.storeSettings).set({ deliveryPrice });
        expect(await quoteCart(db, input)).toMatchObject({
          value: { deliveryPrice, total },
        });
      }
    }));

  it("refuses carts outside the limits", () =>
    withRollback(async (db) => {
      const { id: variantId } = await addVariant(db);
      const bad: unknown[] = [
        null,
        {},
        { items: [] },
        { items: [{ variantId, quantity: 0 }] },
        { items: [{ variantId, quantity: 1.5 }] },
        { items: [{ variantId, quantity: 21 }] },
        { items: [{ variantId: 2 ** 31, quantity: 1 }] },
        { items: [{ variantId: "1", quantity: 1 }] },
        // Merged, this is more than one line may have.
        { items: Array(2).fill({ variantId, quantity: 11 }) },
        { items: Array(21).fill({ variantId, quantity: 1 }) },
      ];
      for (const input of bad) {
        expect(await quoteCart(db, input)).toMatchObject({
          ok: false,
          error: { code: "invalid_input" },
        });
      }
    }));
});
