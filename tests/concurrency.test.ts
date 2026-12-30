import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import * as schema from "@/db/schema";
import { changeOrderStatus, createOrder } from "@/server/orders";
import {
  addAdmin,
  addVariant,
  approve,
  GUEST,
  NOW,
  only,
  orderInput,
  placeOrder,
  stockOf,
} from "./fixtures";
import { withCommits, type TestDb } from "./test-db";

// A race does not show up every time, so each one is run for several rounds.
const ROUNDS = 10;

const create = (db: TestDb, input: unknown) =>
  createOrder(db, input, GUEST, NOW);

const parallel = <T>(count: number, run: (index: number) => Promise<T>) =>
  Promise.all(Array.from({ length: count }, (_, index) => run(index)));

/** How often each outcome happened, for example `{ ok: 1, shop_closed: 2 }`. */
function outcomes(
  results: ({ ok: true } | { ok: false; error: { code: string } })[],
) {
  const counts: Record<string, number> = {};
  for (const result of results) {
    const outcome = result.ok ? "ok" : result.error.code;
    counts[outcome] = (counts[outcome] ?? 0) + 1;
  }
  return counts;
}

describe("parallel orders", () => {
  it("sell the last item once", () =>
    withCommits(async (db) => {
      for (let round = 0; round < ROUNDS; round++) {
        const variant = await addVariant(db, { stock: 1 });
        const results = await parallel(10, () =>
          create(db, orderInput(variant.id)),
        );
        expect(outcomes(results)).toEqual({ ok: 1, items_unavailable: 9 });
        expect(await stockOf(db, variant.id)).toBe(0);
      }
      expect(await db.$count(schema.orders)).toBe(ROUNDS);
    }));

  it("with the same variants in opposite order do not deadlock", () =>
    withCommits(async (db) => {
      for (let round = 0; round < ROUNDS; round++) {
        const variants = await parallel(4, () => addVariant(db, { stock: 100 }));
        const items = variants.map(({ id }) => ({ variantId: id, quantity: 1 }));
        const admin = await addAdmin(db, `admin-${round}`);
        const earlier = await placeOrder(
          db,
          orderInput(0, { items, total: 400_000 }),
        );
        // A cancel locks several variants too, so it takes part.
        const cancel = changeOrderStatus(db, {
          orderId: earlier.id,
          adminId: admin.id,
          to: "cancelled",
          reason: "Sabab",
        });
        const results = await parallel(16, (index) =>
          create(
            db,
            orderInput(0, {
              items: index % 2 ? items : items.toReversed(),
              total: 400_000,
            }),
          ),
        );
        expect(outcomes(results)).toEqual({ ok: 16 });
        expect(await cancel).toMatchObject({ ok: true });
        for (const { id } of variants) expect(await stockOf(db, id)).toBe(84);
      }
    }));

  it("with the same key create one order", () =>
    withCommits(async (db) => {
      for (let round = 0; round < ROUNDS; round++) {
        const variant = await addVariant(db);
        const input = orderInput(variant.id);
        const results = await parallel(10, () => create(db, input));
        expect(outcomes(results)).toEqual({ ok: 10 });
        const orders = results.flatMap((result) =>
          result.ok ? [result.value] : [],
        );
        expect(orders.filter((order) => !order.repeated)).toHaveLength(1);
        expect(new Set(orders.map((order) => order.publicToken)).size).toBe(1);
        expect(await stockOf(db, variant.id)).toBe(4);
      }
    }));

  it("with the same key but different content create one order", () =>
    withCommits(async (db) => {
      for (let round = 0; round < ROUNDS; round++) {
        const variant = await addVariant(db, { stock: 100 });
        const idempotencyKey = randomUUID();
        // Another phone each time, so only the key can stop them.
        const results = await parallel(10, () =>
          create(db, orderInput(variant.id, { idempotencyKey })),
        );
        expect(outcomes(results)).toEqual({ ok: 1, idempotency_key_reused: 9 });
        expect(await stockOf(db, variant.id)).toBe(99);
      }
    }));

  it("from one phone stop at three unconfirmed ones", () =>
    withCommits(async (db) => {
      for (let round = 0; round < ROUNDS; round++) {
        const phone = `+99890555000${round}`;
        const variants = await parallel(8, () => addVariant(db));
        // Different variants, so stock locks do not put them in line.
        const results = await parallel(8, (index) =>
          create(db, orderInput(variants[index]?.id ?? 0, { phone })),
        );
        expect(outcomes(results)).toEqual({ ok: 3, too_many_new_orders: 5 });
      }
    }));

  it("leave nothing behind when the database fails half way", () =>
    withCommits(async (db) => {
      const first = await addVariant(db);
      const second = await addVariant(db);
      // Stock has already been taken when the items are written.
      await db.execute(sql`
        create function fail_order_items() returns trigger language plpgsql
        as $$ begin raise exception 'test failure'; end $$`);
      await db.execute(sql`
        create trigger fail_order_items before insert on order_items
        execute function fail_order_items()`);
      try {
        const items = [first, second].map(({ id }) => ({
          variantId: id,
          quantity: 1,
        }));
        const input = orderInput(0, { items, total: 200_000 });
        await expect(create(db, input)).rejects.toMatchObject({
          cause: { message: "test failure" },
        });
      } finally {
        await db.execute(sql`drop function fail_order_items cascade`);
      }
      expect(await stockOf(db, first.id)).toBe(5);
      expect(await stockOf(db, second.id)).toBe(5);
      expect(await db.$count(schema.orders)).toBe(0);
    }));
});

describe("parallel status changes", () => {
  it("return stock once when cancelled twice", () =>
    withCommits(async (db) => {
      const admins = [await addAdmin(db, "bir"), await addAdmin(db, "ikki")];
      for (let round = 0; round < ROUNDS; round++) {
        const variant = await addVariant(db);
        const order = await placeOrder(db, orderInput(variant.id));
        const results = await parallel(6, (index) =>
          changeOrderStatus(db, {
            orderId: order.id,
            adminId: admins[index % 2]?.id ?? 0,
            to: "cancelled",
            reason: "Sabab",
          }),
        );
        expect(outcomes(results)).toEqual({ ok: 1, invalid_transition: 5 });
        expect(await stockOf(db, variant.id)).toBe(5);
      }
      expect(await db.$count(schema.orderStatusHistory)).toBe(ROUNDS * 2);
    }));

  it("either cancel or hand over, never both", () =>
    withCommits(async (db) => {
      const { id: adminId } = await addAdmin(db);
      for (let round = 0; round < ROUNDS; round++) {
        const variant = await addVariant(db);
        const { id: orderId } = await placeOrder(db, orderInput(variant.id));
        await approve(db, orderId, adminId);
        await changeOrderStatus(db, { orderId, adminId, to: "on_the_way" });

        const [delivered, cancelled] = await Promise.all([
          changeOrderStatus(db, { orderId, adminId, to: "delivered" }),
          changeOrderStatus(db, {
            orderId,
            adminId,
            to: "cancelled",
            reason: "Sabab",
          }),
        ]);
        expect(outcomes([delivered, cancelled])).toEqual({
          ok: 1,
          invalid_transition: 1,
        });
        const payment = only(
          await db
            .select()
            .from(schema.payments)
            .where(eq(schema.payments.orderId, orderId)),
        );
        expect(payment.status).toBe(delivered.ok ? "paid" : "refund_due");
        expect(await stockOf(db, variant.id)).toBe(delivered.ok ? 4 : 5);
      }
    }));
});

describe("withCommits", () => {
  it("starts from an empty database with the settings row", () =>
    withCommits(async (db) => {
      expect(await db.$count(schema.categories)).toBe(0);
      expect(await db.$count(schema.orders)).toBe(0);
      expect(only(await db.select().from(schema.storeSettings))).toMatchObject({
        address: null,
        workingHours: null,
      });
    }));
});
