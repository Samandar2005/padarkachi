import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import * as schema from "@/db/schema";
import { createOrder, type CreatedOrder } from "@/server/orders";
import { decidePayment } from "@/server/payments";
import type { TestDb } from "./test-db";

/** Monday, 15 June 2026, 10:00 in Tashkent. */
export const NOW = new Date("2026-06-15T05:00:00Z");
export const GUEST = { source: "web", customerId: null } as const;

export function only<T>(rows: T[]): T {
  const [row] = rows;
  if (!row || rows.length !== 1) {
    throw new Error(`Expected one row, got ${rows.length}`);
  }
  return row;
}

type ProductValues = Partial<typeof schema.products.$inferInsert> & {
  categoryActive?: boolean;
  variants?: Partial<typeof schema.productVariants.$inferInsert>[];
};

/** One product in its own category, with one variant unless told otherwise. */
export async function addProduct(
  db: TestDb,
  { categoryActive = true, variants = [{}], ...values }: ProductValues = {},
) {
  const unique = randomUUID();
  const category = only(
    await db
      .insert(schema.categories)
      .values({ slug: `c-${unique}`, name: "Test", isActive: categoryActive })
      .returning(),
  );
  const product = only(
    await db
      .insert(schema.products)
      .values({
        slug: `p-${unique}`,
        name: "Test gul",
        categoryId: category.id,
        ...values,
      })
      .returning(),
  );
  const variantRows =
    variants.length === 0
      ? []
      : await db
          .insert(schema.productVariants)
          .values(
            variants.map((variant) => ({
              productId: product.id,
              label: "Standart",
              price: 100_000,
              stock: 5,
              ...variant,
            })),
          )
          .returning();
  return { category, product, variants: variantRows };
}

export async function addVariant(
  db: TestDb,
  values: Partial<typeof schema.productVariants.$inferInsert> = {},
) {
  return only((await addProduct(db, { variants: [values] })).variants);
}

export async function stockOf(db: TestDb, variantId: number) {
  const row = only(
    await db
      .select({ stock: schema.productVariants.stock })
      .from(schema.productVariants)
      .where(eq(schema.productVariants.id, variantId)),
  );
  return row.stock;
}

export async function addAdmin(db: TestDb, login = "admin") {
  return only(
    await db
      .insert(schema.admins)
      .values({ login, name: "Test admin", passwordHash: "unusable" })
      .returning(),
  );
}

let lastPhone = 901_000_000;

/** A valid order for one item of 100 000 so'm; every call has a new phone. */
export function orderInput(variantId: number, overrides: object = {}) {
  return {
    idempotencyKey: randomUUID(),
    name: "Test mijoz",
    phone: `+998${++lastPhone}`,
    deliveryAddress: "Chilonzor 5, 12-uy, 34-xonadon",
    pickupAt: "2026-06-15T12:00:00Z",
    items: [{ variantId, quantity: 1 }],
    total: 100_000,
    ...overrides,
  };
}

/** Creates an order that has to succeed. */
export async function placeOrder(
  db: TestDb,
  input: unknown,
): Promise<CreatedOrder & { id: number }> {
  const result = await createOrder(db, input, GUEST, NOW);
  if (!result.ok) throw new Error(`Order refused: ${result.error.code}`);
  const { id } = only(
    await db
      .select({ id: schema.orders.id })
      .from(schema.orders)
      .where(eq(schema.orders.publicToken, result.value.publicToken)),
  );
  return { ...result.value, id };
}

/** The money has been seen on the card: the only way to a confirmed order. */
export async function approve(
  db: TestDb,
  orderId: number,
  adminId: number,
): Promise<void> {
  const decision = { action: "approve", receiptId: null };
  const result = await decidePayment(db, { orderId, adminId }, decision, NOW);
  if (!result.ok) throw new Error(`Not approved: ${result.error.code}`);
}
