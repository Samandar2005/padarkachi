import { writeFile } from "node:fs/promises";
import path from "node:path";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import * as schema from "@/db/schema";
import {
  deleteProduct,
  getAdminProduct,
  listAdminProducts,
  saveProduct,
} from "@/server/admin-products";
import type { ProductInput, VariantInput } from "@/server/admin-types";
import { getSetBuilderData, listProducts } from "@/server/catalog";
import { changeOrderStatus, createOrder } from "@/server/orders";
import { slugify } from "@/server/slug";
import {
  formOf,
  productInput,
  untilBlocked,
  tempUploadDir,
  variantInput,
} from "./admin-fixtures";
import {
  addAdmin,
  addProduct,
  GUEST,
  NOW,
  only,
  orderInput,
  placeOrder,
  stockOf,
} from "./fixtures";
import { withCommits, withRollback, type TestDb } from "./test-db";

const uploadDir = await tempUploadDir();
const ROUNDS = 10;

/** Saves and has to succeed. */
async function save(db: TestDb, id: number | null, input: unknown) {
  const result = await saveProduct(db, id, input);
  if (!result.ok) throw new Error(`Refused: ${JSON.stringify(result.error)}`);
  return result.value.id;
}

async function saved(db: TestDb, id: number) {
  const product = await getAdminProduct(db, id);
  if (!product) throw new Error("No such product");
  return product;
}

/** The form with its first variant changed. */
function withVariant(
  form: ProductInput,
  overrides: Partial<VariantInput>,
): ProductInput {
  const [first, ...rest] = form.variants;
  if (!first) throw new Error("No variant");
  return { ...form, variants: [{ ...first, ...overrides }, ...rest] };
}

describe("slugify", () => {
  it.each([
    ["Qo'l kremi", "qol-kremi"],
    ["Gʻuncha va oʼyin", "guncha-va-oyin"],
    ["G‘uncha, to’plam № 5!", "guncha-toplam-no-5"],
    ["Қизил атиргул ғунчаси", "qizil-atirgul-gunchasi"],
    ["Ўғил бола учун ҳадя", "ogil-bola-uchun-hadya"],
    ["Щётка", "shyotka"],
    ["Crème Brûlée", "creme-brulee"],
    ["  ---  ", "mahsulot"],
    ["🌹🌹", "mahsulot"],
    ["香水", "mahsulot"],
  ])("%j becomes %j", (name, slug) => {
    expect(slugify(name)).toBe(slug);
  });

  it("stays short and does not end with a dash", () => {
    expect(slugify(`${"a".repeat(79)} b`)).toBe("a".repeat(79));
  });
});

describe("saveProduct", () => {
  it("creates a product that the shop shows", () =>
    withRollback(async (db) => {
      const { category } = await addProduct(db);
      const id = await save(db, null, {
        ...productInput(category.id, {
          name: "  Yangi\n gul ",
          description: " Birinchi\r\nIkkinchi\u0000 ",
          variants: [
            variantInput({ label: "Kichik", price: 90_000, oldPrice: 100_000 }),
            variantInput({ label: "Katta", price: 190_000, isActive: false }),
          ],
        }),
        // Not in the form, so never taken from it.
        isGiftBox: true,
        slug: "mening-manzilim",
      });
      expect(await saved(db, id)).toEqual({
        id,
        slug: "yangi-gul",
        categoryId: category.id,
        name: "Yangi gul",
        description: "Birinchi\nIkkinchi",
        isActive: true,
        isFeatured: false,
        inSetBuilder: true,
        isGiftBox: false,
        variants: [
          {
            id: expect.any(Number),
            label: "Kichik",
            price: 90_000,
            oldPrice: 100_000,
            stock: 5,
            isActive: true,
          },
          expect.objectContaining({ label: "Katta", isActive: false }),
        ],
        images: [],
      });
      const { items } = await listProducts(db, { search: "yangi gul" });
      expect(only(items)).toMatchObject({ slug: "yangi-gul", price: 90_000 });
    }));

  it("numbers equal slugs and never changes one", () =>
    withRollback(async (db) => {
      const { category } = await addProduct(db);
      const input = productInput(category.id, { name: "Atir" });
      const ids = [];
      for (let i = 0; i < 3; i++) ids.push(await save(db, null, input));
      const slugs = [];
      for (const id of ids) slugs.push((await saved(db, id)).slug);
      expect(slugs).toEqual(["atir", "atir-2", "atir-3"]);

      const id = ids[1] ?? 0;
      await save(db, id, { ...(await formOf(db, id)), name: "Boshqa nom" });
      expect(await saved(db, id)).toMatchObject({
        name: "Boshqa nom",
        slug: "atir-2",
      });
    }));

  it("names every bad field with its place", () =>
    withRollback(async (db) => {
      const { category } = await addProduct(db);
      const good = productInput(category.id);
      const fields = async (input: unknown) => {
        const result = await saveProduct(db, null, input);
        if (result.ok || result.error.code !== "invalid_input") {
          throw new Error("Expected invalid_input");
        }
        return result.error.fields;
      };

      expect(
        await fields({
          ...good,
          name: "a",
          description: "x".repeat(3001),
          variants: [
            variantInput({ price: 0, stock: 100_001 }),
            variantInput({ label: " ", price: 1.5, stock: -1 }),
          ],
        }),
      ).toEqual([
        "name",
        "description",
        "variants.0.price",
        "variants.0.stock",
        "variants.1.label",
        "variants.1.price",
        "variants.1.stock",
      ]);
      expect(
        await fields({ ...good, variants: [variantInput({ oldPrice: 100_000 })] }),
      ).toEqual(["variants.0.oldPrice"]);
      expect(
        await fields({
          ...good,
          variants: [variantInput({ price: 1_000_000_001 })],
        }),
      ).toEqual(["variants.0.price"]);
      expect(
        await fields({ ...good, variants: [variantInput({ id: 1 })] }),
      ).toEqual(["variants.0.stockWas"]);
      expect(await fields({ ...good, variants: [] })).toEqual(["variants"]);
      expect(
        await fields({ ...good, variants: Array(21).fill(variantInput()) }),
      ).toEqual(["variants"]);
      expect(
        await fields({ ...good, variants: [variantInput({ isActive: false })] }),
      ).toEqual(["variants"]);
      expect(await fields({ ...good, categoryId: category.id + 999 })).toEqual([
        "categoryId",
      ]);
      expect(await fields({ ...good, categoryId: 2 ** 31 })).toEqual([
        "categoryId",
      ]);
      expect(await fields({ ...good, images: Array(9).fill({ path: "x" }) }))
        .toEqual(["images"]);
      expect(await fields(null)).toEqual([]);
      expect(await db.$count(schema.products)).toBe(1);
    }));

  it("lets a hidden product have only hidden variants", () =>
    withRollback(async (db) => {
      const { category } = await addProduct(db);
      await save(
        db,
        null,
        productInput(category.id, {
          isActive: false,
          variants: [variantInput({ isActive: false })],
        }),
      );
    }));

  it("replaces values, adds a variant and keeps the shown order", () =>
    withRollback(async (db) => {
      const { product } = await addProduct(db, {
        variants: [{ label: "Bir" }, { label: "Ikki", price: 200_000 }],
      });
      const form = await formOf(db, product.id);
      const [one, two] = form.variants;
      if (!one || !two) throw new Error("Variants missing");
      await save(db, product.id, {
        ...form,
        isFeatured: true,
        inSetBuilder: false,
        variants: [
          variantInput({ label: "Uch", stock: 7 }),
          { ...two, price: 210_000 },
          { ...one, isActive: false, stock: 9 },
        ],
      });
      expect(await saved(db, product.id)).toMatchObject({
        isFeatured: true,
        inSetBuilder: false,
        variants: [
          { label: "Uch", stock: 7 },
          { id: two.id, label: "Ikki", price: 210_000, stock: 5 },
          { id: one.id, label: "Bir", isActive: false, stock: 9 },
        ],
      });
    }));

  it("keeps the gift box a gift box and ignores what it has no use for", () =>
    withRollback(async (db) => {
      const { product } = await addProduct(db, {
        isGiftBox: true,
        inSetBuilder: false,
        variants: [{ price: 45_000 }],
      });
      const form = withVariant(await formOf(db, product.id), { price: 50_000 });
      await save(db, product.id, {
        ...form,
        inSetBuilder: true,
        isFeatured: true,
      });
      expect(await saved(db, product.id)).toMatchObject({
        isGiftBox: true,
        inSetBuilder: false,
        isFeatured: false,
      });
      expect((await getSetBuilderData(db)).box?.price).toBe(50_000);
    }));

  it("refuses a form that does not have the saved variants", () =>
    withRollback(async (db) => {
      const { product } = await addProduct(db, { variants: [{}, {}] });
      const other = await addProduct(db);
      const form = await formOf(db, product.id);
      const [one, two] = form.variants;
      const foreign = (await formOf(db, other.product.id)).variants[0];
      for (const variants of [
        [one],
        [one, one],
        [one, two, foreign],
        [one, foreign],
        [variantInput()],
      ]) {
        expect(await saveProduct(db, product.id, { ...form, variants })).toEqual(
          { ok: false, error: { code: "product_changed" } },
        );
      }
      expect(
        await saveProduct(db, null, { ...form, variants: [one] }),
      ).toEqual({ ok: false, error: { code: "product_changed" } });
    }));

  it("does not find a product that is not there", () =>
    withRollback(async (db) => {
      const { category, product } = await addProduct(db);
      for (const id of [product.id + 999, 0, -1, 1.5, NaN, 2 ** 31]) {
        const error = { ok: false, error: { code: "product_not_found" } };
        expect(await saveProduct(db, id, productInput(category.id))).toEqual(
          error,
        );
        expect(await deleteProduct(db, id)).toEqual(error);
        expect(await getAdminProduct(db, id)).toBeNull();
      }
    }));

  it("takes photos that are uploaded or already there, in the shown order", () =>
    withRollback(async (db) => {
      const uploaded = `${"a".repeat(32)}-foto.webp`;
      await writeFile(path.join(uploadDir, uploaded), "x");
      await writeFile(path.join(uploadDir, "secret.webp"), "x");
      const { product } = await addProduct(db);
      await db.insert(schema.productImages).values({
        productId: product.id,
        path: "/namuna/gul.webp",
        alt: "Eski surat",
      });
      const form = await formOf(db, product.id);
      const old = { path: "/namuna/gul.webp" };
      const fresh = { path: `/rasm/${uploaded}` };

      await save(db, product.id, { ...form, images: [fresh, old, fresh] });
      expect((await saved(db, product.id)).images).toEqual([fresh, old]);
      expect(
        await db.select().from(schema.productImages).orderBy(schema.productImages.sortOrder),
      ).toMatchObject([{ alt: "" }, { alt: "Eski surat" }]);

      const bad = [
        "/namuna/boshqa.webp",
        `/rasm/${"b".repeat(32)}.webp`,
        "/rasm/secret.webp",
        `/rasm/../${uploaded}`,
        `/rasm/x/../${uploaded}`,
        `https://evil.test/rasm/${uploaded}`,
        `${fresh.path}\u0000`,
        "",
      ];
      for (const wrong of bad) {
        expect(
          await saveProduct(db, product.id, {
            ...form,
            images: [fresh, { path: wrong }],
          }),
        ).toEqual({
          ok: false,
          error: { code: "invalid_input", fields: ["images.1.path"] },
        });
      }
      await save(db, product.id, { ...form, images: [] });
      expect((await saved(db, product.id)).images).toEqual([]);
    }));
});

describe("stock in the form", () => {
  it("leaves pieces sold in the meantime sold", () =>
    withRollback(async (db) => {
      const { product, variants } = await addProduct(db);
      const variantId = only(variants).id;
      const form = await formOf(db, product.id);
      await placeOrder(db, orderInput(variantId));
      await save(db, product.id, { ...form, name: "Yangi nom" });
      expect(await stockOf(db, variantId)).toBe(4);
    }));

  it("refuses an edited one that has changed, and saves nothing", () =>
    withRollback(async (db) => {
      const { product, variants } = await addProduct(db, {
        variants: [{}, {}, {}],
      });
      const [one, two, three] = variants;
      if (!one || !two || !three) throw new Error("Variants missing");
      const form = await formOf(db, product.id);
      await placeOrder(db, orderInput(one.id));
      await placeOrder(db, orderInput(two.id));
      const input = {
        ...form,
        name: "Yangi nom",
        variants: form.variants.map((variant) =>
          // The second one is untouched, the third did not change.
          variant.id === two.id ? variant : { ...variant, stock: 20 },
        ),
      };
      expect(await saveProduct(db, product.id, input)).toEqual({
        ok: false,
        error: { code: "stock_changed", variants: [{ id: one.id, stock: 4 }] },
      });
      expect((await saved(db, product.id)).name).toBe("Test gul");
      expect(await stockOf(db, three.id)).toBe(5);

      // The answer has what the next attempt needs.
      input.variants = input.variants.map((variant) =>
        variant.id === one.id ? { ...variant, stockWas: 4 } : variant,
      );
      await save(db, product.id, input);
      expect(await stockOf(db, one.id)).toBe(20);
      expect(await stockOf(db, two.id)).toBe(4);
      expect(await stockOf(db, three.id)).toBe(20);
    }));
});

describe("deleteProduct", () => {
  it("removes a product nobody ordered, with all that belongs to it", () =>
    withRollback(async (db) => {
      const { product } = await addProduct(db, { variants: [{}, {}] });
      await db
        .insert(schema.productImages)
        .values({ productId: product.id, path: "/namuna/gul.webp" });
      expect(await deleteProduct(db, product.id)).toEqual({
        ok: true,
        value: { id: product.id },
      });
      expect(await db.$count(schema.productVariants)).toBe(0);
      expect(await db.$count(schema.productImages)).toBe(0);
    }));

  it("keeps an ordered one, even when the order was cancelled", () =>
    withRollback(async (db) => {
      const { product, variants } = await addProduct(db);
      const order = await placeOrder(db, orderInput(only(variants).id));
      const { id: adminId } = await addAdmin(db);
      await changeOrderStatus(db, {
        orderId: order.id,
        adminId,
        to: "cancelled",
        reason: "Sabab",
      });
      expect(await deleteProduct(db, product.id)).toEqual({
        ok: false,
        error: { code: "product_has_orders" },
      });
    }));

  it("keeps the gift box", () =>
    withRollback(async (db) => {
      const { product } = await addProduct(db, { isGiftBox: true });
      expect(await deleteProduct(db, product.id)).toEqual({
        ok: false,
        error: { code: "gift_box_required" },
      });
    }));
});

describe("listAdminProducts", () => {
  it("shows hidden products and sums active variants", () =>
    withRollback(async (db) => {
      const box = await addProduct(db, {
        name: "Quti",
        isGiftBox: true,
        isActive: false,
        categoryActive: false,
        variants: [{ isActive: false }],
      });
      const rose = await addProduct(db, {
        name: "Atirgul",
        createdAt: new Date(Date.now() + 1000),
        variants: [
          { price: 100, stock: 2 },
          { price: 300, stock: 3 },
          { price: 900, stock: 50, isActive: false },
        ],
      });
      await db.insert(schema.productImages).values([
        { productId: rose.product.id, path: "/ikki", sortOrder: 1 },
        { productId: rose.product.id, path: "/bir", sortOrder: 0 },
      ]);
      expect(await listAdminProducts(db)).toEqual({
        items: [
          {
            id: rose.product.id,
            name: "Atirgul",
            categoryName: "Test",
            isActive: true,
            isGiftBox: false,
            minPrice: 100,
            maxPrice: 300,
            stock: 5,
            image: { path: "/bir" },
          },
          {
            id: box.product.id,
            name: "Quti",
            categoryName: "Test",
            isActive: false,
            isGiftBox: true,
            minPrice: null,
            maxPrice: null,
            stock: 0,
            image: null,
          },
        ],
        total: 2,
        page: 1,
        pageCount: 1,
      });

      const names = async (query: Parameters<typeof listAdminProducts>[1]) =>
        (await listAdminProducts(db, query)).items.map((item) => item.name);
      expect(await names({ search: "ATIR\u0000 gul" })).toEqual(["Atirgul"]);
      expect(await names({ search: "%" })).toEqual([]);
      expect(await names({ categoryId: box.category.id })).toEqual(["Quti"]);
      for (const categoryId of [NaN, 0, 2 ** 31]) {
        expect(await names({ categoryId })).toEqual([]);
      }
    }));

  it("goes to the last page when there are fewer", () =>
    withRollback(async (db) => {
      const { category } = await addProduct(db);
      await db.insert(schema.products).values(
        Array.from({ length: 30 }, (_, index) => ({
          slug: `g-${index}`,
          name: "Gul",
          categoryId: category.id,
        })),
      );
      const page = await listAdminProducts(db, { page: 9 });
      expect(page).toMatchObject({ total: 31, page: 2, pageCount: 2 });
      expect(page.items).toHaveLength(1);
    }));
});

describe("at the same time", () => {
  const order = (db: TestDb, input: unknown) =>
    createOrder(db, input, GUEST, NOW);

  it("an edit and orders lose no stock and do not deadlock", () =>
    withCommits(async (db) => {
      const { id: adminId } = await addAdmin(db);
      for (let round = 0; round < ROUNDS; round++) {
        const { product, variants } = await addProduct(db, {
          variants: [{ stock: 50 }, { stock: 50 }],
        });
        const [one, two] = variants;
        if (!one || !two) throw new Error("Variants missing");
        const items = [one, two].map(({ id }) => ({
          variantId: id,
          quantity: 1,
        }));
        const input = (reversed: boolean) =>
          orderInput(0, {
            items: reversed ? items.toReversed() : items,
            total: 200_000,
          });
        const earlier = await placeOrder(db, input(false));

        const form = await formOf(db, product.id);
        // The first stock is edited, the second one is not.
        const edited = withVariant(form, { stock: 80, label: "Yangi" });
        edited.variants.reverse();
        const [orders, edit, cancel] = await Promise.all([
          Promise.all(
            Array.from({ length: 8 }, (_, i) => order(db, input(i % 2 === 0))),
          ),
          saveProduct(db, product.id, edited),
          changeOrderStatus(db, {
            orderId: earlier.id,
            adminId,
            to: "cancelled",
            reason: "Sabab",
          }),
        ]);
        expect(orders.every((result) => result.ok)).toBe(true);
        expect(cancel.ok).toBe(true);
        expect(await stockOf(db, two.id)).toBe(42);
        if (edit.ok) {
          // The compared stock was there, so what came before added up to 0.
          expect(await stockOf(db, one.id)).toBe(73);
        } else {
          expect(edit.error.code).toBe("stock_changed");
          expect(await stockOf(db, one.id)).toBe(42);
        }
      }
    }));

  it("an order that waited for the edit does not buy what was hidden", () =>
    withCommits(async (db) => {
      const { product, variants } = await addProduct(db);
      const variantId = only(variants).id;
      const form = await formOf(db, product.id);
      let waiting: ReturnType<typeof order> | undefined;
      await db.transaction(async (tx) => {
        await save(tx, product.id, { ...form, isActive: false });
        waiting = order(db, orderInput(variantId));
        await untilBlocked(db);
      });
      expect(await waiting).toEqual({
        ok: false,
        error: {
          code: "items_unavailable",
          lines: [{ variantId, problem: { code: "unavailable" } }],
        },
      });
      expect(await stockOf(db, variantId)).toBe(5);
    }));

  it("an order that waited for a new price asks the customer again", () =>
    withCommits(async (db) => {
      const { product, variants } = await addProduct(db);
      const form = await formOf(db, product.id);
      let waiting: ReturnType<typeof order> | undefined;
      await db.transaction(async (tx) => {
        await save(tx, product.id, withVariant(form, { price: 120_000 }));
        waiting = order(db, orderInput(only(variants).id));
        await untilBlocked(db);
      });
      expect(await waiting).toEqual({
        ok: false,
        error: { code: "total_changed", total: 120_000 },
      });
    }));

  it("an edit that waited for an order sees the sold piece", () =>
    withCommits(async (db) => {
      const { product, variants } = await addProduct(db);
      const variantId = only(variants).id;
      const form = await formOf(db, product.id);
      let waiting: ReturnType<typeof saveProduct> | undefined;
      await db.transaction(async (tx) => {
        await placeOrder(tx, orderInput(variantId));
        waiting = saveProduct(db, product.id, withVariant(form, { stock: 9 }));
        await untilBlocked(db);
      });
      expect(await waiting).toEqual({
        ok: false,
        error: { code: "stock_changed", variants: [{ id: variantId, stock: 4 }] },
      });
    }));

  it("a delete that waited for an order keeps the product", () =>
    withCommits(async (db) => {
      const { product, variants } = await addProduct(db);
      let waiting: ReturnType<typeof deleteProduct> | undefined;
      await db.transaction(async (tx) => {
        await placeOrder(tx, orderInput(only(variants).id));
        waiting = deleteProduct(db, product.id);
        await untilBlocked(db);
      });
      expect(await waiting).toEqual({
        ok: false,
        error: { code: "product_has_orders" },
      });
    }));

  it("a delete, an edit and orders end in one consistent state", () =>
    withCommits(async (db) => {
      for (let round = 0; round < ROUNDS; round++) {
        const { product, variants } = await addProduct(db, {
          variants: [{}, {}],
        });
        const ids = variants.map((variant) => variant.id);
        const form = await formOf(db, product.id);
        const place = (variantIds: number[]) =>
          order(
            db,
            orderInput(0, {
              items: variantIds.map((variantId) => ({ variantId, quantity: 1 })),
              total: 200_000,
            }),
          );
        const [first, deleted, edited, second] = await Promise.all([
          place(ids),
          deleteProduct(db, product.id),
          saveProduct(db, product.id, form),
          place(ids.toReversed()),
        ]);
        const orders = [first, second];
        const left = await getAdminProduct(db, product.id);
        if (deleted.ok) {
          expect(left).toBeNull();
          for (const result of orders) {
            expect(result).toMatchObject({
              error: { code: "items_unavailable" },
            });
          }
          if (!edited.ok) expect(edited.error.code).toBe("product_not_found");
        } else {
          expect(deleted.error.code).toBe("product_has_orders");
          expect(edited.ok).toBe(true);
          expect(orders.every((result) => result.ok)).toBe(true);
          expect(left?.variants.map((variant) => variant.stock)).toEqual([3, 3]);
        }
      }
      // A null would mean that a deleted variant had been sold.
      const items = await db.select().from(schema.orderItems);
      expect(items.every((item) => item.variantId !== null)).toBe(true);
    }));

  it("products with one name get different slugs", () =>
    withCommits(async (db) => {
      const { category } = await addProduct(db);
      const ids = await Promise.all(
        Array.from({ length: 8 }, () =>
          save(db, null, productInput(category.id, { name: "Atir" })),
        ),
      );
      expect(new Set(ids).size).toBe(8);
      const rows = await db
        .select({ slug: schema.products.slug })
        .from(schema.products)
        .where(eq(schema.products.name, "Atir"));
      expect(rows.map((row) => row.slug).sort()).toEqual([
        "atir",
        ...[2, 3, 4, 5, 6, 7, 8].map((number) => `atir-${number}`),
      ]);
    }));
});
