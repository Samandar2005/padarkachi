import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import * as schema from "@/db/schema";
import { withRollback, type TestDb } from "./test-db";

function only<T>(rows: T[]): T {
  const [row] = rows;
  if (!row || rows.length !== 1) {
    throw new Error(`Expected one row, got ${rows.length}`);
  }
  return row;
}

/** Drizzle wraps driver errors; the violated constraint is on the cause. */
async function expectConstraint(query: PromiseLike<unknown>, name: string) {
  await expect(query).rejects.toMatchObject({ cause: { constraint: name } });
}

async function createProduct(db: TestDb) {
  const category = only(
    await db
      .insert(schema.categories)
      .values({ slug: "test", name: "Test" })
      .returning(),
  );
  const product = only(
    await db
      .insert(schema.products)
      .values({ slug: "test", name: "Test gul", categoryId: category.id })
      .returning(),
  );
  return { category, product };
}

async function createVariant(
  db: TestDb,
  values: Partial<typeof schema.productVariants.$inferInsert> = {},
) {
  const { category, product } = await createProduct(db);
  const variant = only(
    await db
      .insert(schema.productVariants)
      .values({
        productId: product.id,
        label: "Standart",
        price: 100_000,
        stock: 5,
        ...values,
      })
      .returning(),
  );
  return { category, product, variant };
}

async function createOrder(db: TestDb) {
  return only(
    await db
      .insert(schema.orders)
      .values({
        source: "web",
        customerName: "Test mijoz",
        phone: "+998000000000",
        deliveryAddress: "Test manzil",
        pickupAt: new Date("2030-01-01T10:00:00Z"),
        total: 100_000,
        idempotencyKey: randomUUID(),
        requestHash: "test",
      })
      .returning(),
  );
}

describe("product variants", () => {
  it("rejects negative stock", () =>
    withRollback(async (db) => {
      const { variant } = await createVariant(db, { stock: 0 });
      await expectConstraint(
        db
          .update(schema.productVariants)
          .set({ stock: -1 })
          .where(eq(schema.productVariants.id, variant.id)),
        "product_variants_stock_not_negative",
      );
    }));

  it("rejects a price of zero", () =>
    withRollback(async (db) => {
      await expectConstraint(
        createVariant(db, { price: 0 }),
        "product_variants_price_positive",
      );
    }));

  it.each([99_999, 100_000])(
    "rejects old price %i when the price is 100000",
    (oldPrice) =>
      withRollback(async (db) => {
        await expectConstraint(
          createVariant(db, { price: 100_000, oldPrice }),
          "product_variants_old_price_above_price",
        );
      }),
  );

  it("accepts an old price above the price, returned as a number", () =>
    withRollback(async (db) => {
      const { variant } = await createVariant(db, { oldPrice: 100_001 });
      expect(variant.oldPrice).toBe(100_001);
    }));
});

describe("catalog deletion", () => {
  it("refuses to delete a category that has products", () =>
    withRollback(async (db) => {
      const { category } = await createProduct(db);
      await expectConstraint(
        db
          .delete(schema.categories)
          .where(eq(schema.categories.id, category.id)),
        "products_category_id_categories_id_fk",
      );
    }));

  it("keeps the order item snapshot when the product is deleted", () =>
    withRollback(async (db) => {
      const { product, variant } = await createVariant(db);
      const order = await createOrder(db);
      await db.insert(schema.orderItems).values({
        orderId: order.id,
        variantId: variant.id,
        productName: product.name,
        variantLabel: variant.label,
        unitPrice: variant.price,
        quantity: 2,
      });

      // Deleting the product removes its variants as well.
      await db
        .delete(schema.products)
        .where(eq(schema.products.id, product.id));

      expect(await db.select().from(schema.productVariants)).toEqual([]);
      expect(only(await db.select().from(schema.orderItems))).toMatchObject({
        orderId: order.id,
        variantId: null,
        productName: "Test gul",
        variantLabel: "Standart",
        unitPrice: 100_000,
        quantity: 2,
      });
    }));
});

describe("receipts", () => {
  it("allows only one that waits per order", () =>
    withRollback(async (db) => {
      const { id: orderId } = await createOrder(db);
      const receipt = {
        orderId,
        kind: "photo",
        isDocument: false,
        fileId: "a",
        fileUniqueId: "a",
      } as const;
      const [first] = await db
        .insert(schema.receipts)
        .values(receipt)
        .returning();
      await db.update(schema.receipts).set({ state: "rejected" });
      await db.insert(schema.receipts).values(receipt);
      expect(first?.state).toBe("waiting");
      await expectConstraint(
        db.insert(schema.receipts).values(receipt),
        "receipts_single_waiting",
      );
    }));
});

describe("orders", () => {
  it("assigns consecutive numbers and distinct random tokens", () =>
    withRollback(async (db) => {
      const first = await createOrder(db);
      const second = await createOrder(db);
      expect(first.orderNumber).toBeGreaterThanOrEqual(1001);
      expect(second.orderNumber).toBe(first.orderNumber + 1);
      expect(second.publicToken).not.toBe(first.publicToken);
      expect(first.publicToken).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4/);
      expect(first.orderCode).toMatch(/^[0-9a-f]{32}$/);
      expect(second.orderCode).not.toBe(first.orderCode);
      expect(first.publicToken.replaceAll("-", "")).not.toBe(first.orderCode);
    }));

  it("rejects an item with quantity zero", () =>
    withRollback(async (db) => {
      const order = await createOrder(db);
      await expectConstraint(
        db.insert(schema.orderItems).values({
          orderId: order.id,
          productName: "Test gul",
          variantLabel: "Standart",
          unitPrice: 1,
          quantity: 0,
        }),
        "order_items_quantity_positive",
      );
    }));
});

describe("payments", () => {
  it("rejects a repeated external id from the same provider", () =>
    withRollback(async (db) => {
      const pay = async (provider: "click" | "payme") => {
        const { id: orderId } = await createOrder(db);
        const values = { orderId, amount: 100_000, externalId: "tx-1" };
        await db.insert(schema.payments).values({ ...values, provider });
      };
      await pay("click");
      // The same id from another provider is a different payment.
      await pay("payme");
      await expectConstraint(
        pay("click"),
        "payments_provider_external_id_unique",
      );
    }));

  it("allows one per order, and many without an external id", () =>
    withRollback(async (db) => {
      const payment = { amount: 50_000, provider: "card_p2p" } as const;
      const first = { ...payment, orderId: (await createOrder(db)).id };
      const second = { ...payment, orderId: (await createOrder(db)).id };
      await db.insert(schema.payments).values([first, second]);
      expect(await db.$count(schema.payments)).toBe(2);
      await expectConstraint(
        db.insert(schema.payments).values(first),
        "payments_order_id_unique",
      );
    }));

  it("refuses to delete an order that has payments", () =>
    withRollback(async (db) => {
      const { id: orderId } = await createOrder(db);
      await db
        .insert(schema.payments)
        .values({ orderId, amount: 100_000, provider: "in_store" });
      await expectConstraint(
        db.delete(schema.orders).where(eq(schema.orders.id, orderId)),
        "payments_order_id_orders_id_fk",
      );
    }));
});

describe("store settings", () => {
  it("has its row right after the migrations", () =>
    withRollback(async (db) => {
      expect(only(await db.select().from(schema.storeSettings))).toMatchObject({
        id: 1,
        address: null,
        timezone: "Asia/Tashkent",
      });
    }));

  it("rejects a second row with another id", () =>
    withRollback(async (db) => {
      await expectConstraint(
        db.insert(schema.storeSettings).values({ id: 2, shopName: "Boshqa" }),
        "store_settings_single_row",
      );
    }));

  it("rejects a second row with the default id", () =>
    withRollback(async (db) => {
      await expectConstraint(
        db.insert(schema.storeSettings).values({ shopName: "Boshqa" }),
        "store_settings_pkey",
      );
    }));

  it("refuses to delete the row", () =>
    withRollback(async (db) => {
      await expect(db.delete(schema.storeSettings)).rejects.toMatchObject({
        cause: { message: "store_settings must keep its single row" },
      });
    }));
});

describe("the location of an order", () => {
  it.each([
    [{ deliveryLat: 41 }, "orders_location_complete"],
    [{ deliveryLng: 69 }, "orders_location_complete"],
    [{ deliveryLat: 91, deliveryLng: 69 }, "orders_delivery_lat_range"],
    [{ deliveryLat: NaN, deliveryLng: 69 }, "orders_delivery_lat_range"],
    [{ deliveryLat: 41, deliveryLng: -181 }, "orders_delivery_lng_range"],
  ])("cannot be %j", (values, constraint) =>
    withRollback(async (db) => {
      await createOrder(db);
      await expectConstraint(db.update(schema.orders).set(values), constraint);
    }),
  );
});
