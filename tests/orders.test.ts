import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import * as schema from "@/db/schema";
import type { OrderStatus } from "@/server/orders";
import {
  changeOrderStatus,
  createOrder,
  getPublicOrder,
} from "@/server/orders";
import { getAdminOrder } from "@/server/admin-orders";
import { normalizePhone } from "@/server/input";
import {
  addAdmin,
  addProduct,
  addVariant,
  approve,
  GUEST,
  NOW,
  only,
  orderInput,
  placeOrder,
  stockOf,
} from "./fixtures";
import { withRollback, type TestDb } from "./test-db";

const create = (db: TestDb, input: unknown) =>
  createOrder(db, input, GUEST, NOW);

const failure = (error: object) => ({ ok: false, error });

describe("normalizePhone", () => {
  it.each([
    "+998901234567",
    "998901234567",
    "00998901234567",
    "901234567",
    "8901234567",
    " 90 123-45-67 ",
    "+998 (90) 123.45.67",
    "+998\u00a090\u00a0123\u201345\u201367",
  ])("accepts %j", (input) => {
    expect(normalizePhone(input)).toBe("+998901234567");
  });

  it("does not take the 8 of an operator code for a prefix", () => {
    expect(normalizePhone("881234567")).toBe("+998881234567");
  });

  it.each([
    "",
    "12345",
    "+901234567",
    "+79161234567",
    "9012345678",
    "90123456a",
    "+998 001 23 45 67",
    "+998901234567890",
  ])("refuses %j", (input) => {
    expect(normalizePhone(input)).toBeNull();
  });
});

describe("createOrder", () => {
  it("stores snapshots, takes stock and writes history", () =>
    withRollback(async (db) => {
      const { variants } = await addProduct(db, {
        variants: [
          { price: 100, stock: 5 },
          { price: 1_000, stock: 3, label: "Katta" },
        ],
      });
      const [small, large] = variants;
      if (!small || !large) throw new Error("Variants missing");

      const { id, total } = await placeOrder(
        db,
        orderInput(0, {
          name: "  Ali \n Valiyev ",
          phone: "90 123 45 67",
          note: "  ",
          cardText: "Tug'ilgan kun\r\nbilan!\u0000",
          deliveryAddress: "  Yunusobod  4,\r\n\n 1-uy \u0000",
          items: [
            { variantId: large.id, quantity: 1 },
            { variantId: small.id, quantity: 1, price: 1 },
            { variantId: small.id, quantity: 1 },
          ],
          total: 1_200,
          // Only the server decides these.
          source: "mini_app",
          customerId: 1,
          status: "delivered",
          payment: "paid",
          deliveryPrice: 1,
        }),
      );

      expect(total).toBe(1_200);
      expect(await stockOf(db, small.id)).toBe(3);
      expect(await stockOf(db, large.id)).toBe(2);
      expect(only(await db.select().from(schema.orders))).toMatchObject({
        id,
        source: "web",
        customerId: null,
        status: "new",
        customerName: "Ali Valiyev",
        phone: "+998901234567",
        pickupAt: new Date("2026-06-15T12:00:00Z"),
        note: null,
        cardText: "Tug'ilgan kun\nbilan!",
        deliveryAddress: "Yunusobod 4,\n1-uy",
        deliveryPrice: null,
        total: 1_200,
      });
      expect(
        await db.select().from(schema.orderItems).orderBy(schema.orderItems.id),
      ).toMatchObject([
        {
          variantId: small.id,
          productName: "Test gul",
          variantLabel: "Standart",
          unitPrice: 100,
          quantity: 2,
        },
        { variantId: large.id, variantLabel: "Katta", quantity: 1 },
      ]);
      expect(
        only(await db.select().from(schema.orderStatusHistory)),
      ).toMatchObject({
        orderId: id,
        fromStatus: null,
        toStatus: "new",
        changedByAdminId: null,
      });
    }));

  it("keeps the source and customer given by the server", () =>
    withRollback(async (db) => {
      const variant = await addVariant(db);
      const customer = only(
        await db.insert(schema.customers).values({ name: "Ali" }).returning(),
      );
      await createOrder(
        db,
        orderInput(variant.id),
        { source: "mini_app", customerId: customer.id },
        NOW,
      );
      expect(only(await db.select().from(schema.orders))).toMatchObject({
        source: "mini_app",
        customerId: customer.id,
      });
    }));

  it("names every bad field", () =>
    withRollback(async (db) => {
      const result = await create(db, {
        idempotencyKey: "x",
        name: " a ",
        phone: "123",
        deliveryAddress: " uy ",
        pickupAt: "2026-06-15T12:00:00",
        note: "x".repeat(501),
        cardText: "x".repeat(301),
        items: [],
        total: -1,
      });
      expect(result).toEqual(
        failure({
          code: "invalid_input",
          fields: [
            "idempotencyKey",
            "name",
            "phone",
            "deliveryAddress",
            "pickupAt",
            "note",
            "cardText",
            "items",
            "total",
          ],
        }),
      );
      expect(await create(db, "text")).toEqual(
        failure({ code: "invalid_input", fields: [] }),
      );
    }));

  it("changes nothing when one line fails", () =>
    withRollback(async (db) => {
      const good = await addVariant(db);
      const short = await addVariant(db, { stock: 1 });
      const { variants } = await addProduct(db, { isActive: false });
      const hidden = only(variants);
      const result = await create(
        db,
        orderInput(0, {
          items: [
            { variantId: good.id, quantity: 1 },
            { variantId: short.id, quantity: 2 },
            { variantId: hidden.id, quantity: 1 },
          ],
          total: 400_000,
        }),
      );
      expect(result).toEqual(
        failure({
          code: "items_unavailable",
          lines: [
            {
              variantId: short.id,
              problem: { code: "insufficient_stock", available: 1 },
            },
            { variantId: hidden.id, problem: { code: "unavailable" } },
          ],
        }),
      );
      expect(await stockOf(db, good.id)).toBe(5);
      expect(await db.$count(schema.orders)).toBe(0);
    }));

  it("refuses a total that is not the current one, then accepts it", () =>
    withRollback(async (db) => {
      const variant = await addVariant(db);
      const input = orderInput(variant.id);
      await db.update(schema.productVariants).set({ price: 120_000 });
      expect(await create(db, input)).toEqual(
        failure({ code: "total_changed", total: 120_000 }),
      );
      expect(await stockOf(db, variant.id)).toBe(5);
      // The refused submit did not use the key up.
      await placeOrder(db, { ...input, total: 120_000 });
      expect(await stockOf(db, variant.id)).toBe(4);
    }));

  it("adds the price of the delivery, unless it is agreed by phone", () =>
    withRollback(async (db) => {
      const variant = await addVariant(db);
      const setPrice = (deliveryPrice: number | null) =>
        db.update(schema.storeSettings).set({ deliveryPrice });
      const order = async (total: number) => {
        const result = await create(db, orderInput(variant.id, { total }));
        return result.ok ? result.value.total : result.error;
      };
      await setPrice(30_000);
      expect(await order(100_000)).toEqual({
        code: "total_changed",
        total: 130_000,
      });
      expect(await order(130_000)).toBe(130_000);
      await setPrice(0);
      expect(await order(130_000)).toEqual({
        code: "total_changed",
        total: 100_000,
      });
      expect(await order(100_000)).toBe(100_000);
      await setPrice(null);
      expect(await order(100_000)).toBe(100_000);

      const orders = await db
        .select({ price: schema.orders.deliveryPrice, total: schema.orders.total })
        .from(schema.orders)
        .orderBy(schema.orders.id);
      expect(orders).toEqual([
        { price: 30_000, total: 130_000 },
        { price: 0, total: 100_000 },
        { price: null, total: 100_000 },
      ]);
      const payments = await db
        .select()
        .from(schema.payments)
        .orderBy(schema.payments.id);
      expect(payments.map(({ amount }) => amount)).toEqual([
        130_000, 100_000, 100_000,
      ]);
    }));

  it("returns the original order for a repeat, even after changes", () =>
    withRollback(async (db) => {
      const variant = await addVariant(db, { stock: 1 });
      const input = orderInput(variant.id);
      const first = await create(db, input);
      await db.update(schema.productVariants).set({ price: 1, isActive: false });

      const later = new Date("2027-01-01T00:00:00Z");
      const same = {
        ...input,
        idempotencyKey: input.idempotencyKey.toUpperCase(),
        phone: input.phone.replace("+", " "),
      };
      const second = await createOrder(db, same, GUEST, later);
      expect(first).toMatchObject({ ok: true, value: { repeated: false } });
      expect(second).toEqual({
        ok: true,
        value: { ...(first.ok && first.value), repeated: true },
      });
      expect(await db.$count(schema.orders)).toBe(1);
    }));

  it("refuses a used key with any other content", () =>
    withRollback(async (db) => {
      const variant = await addVariant(db);
      const input = orderInput(variant.id);
      await placeOrder(db, input);
      const reused = failure({ code: "idempotency_key_reused" });
      for (const change of [
        { name: "Boshqa mijoz" },
        { phone: "+998935554433" },
        { deliveryAddress: "Boshqa manzil" },
        { pickupAt: "2026-06-15T13:00:00Z" },
        { note: "Izoh" },
        { cardText: "Tabrik" },
        { items: [{ variantId: variant.id, quantity: 2 }] },
        { total: 1 },
      ]) {
        expect(await create(db, { ...input, ...change })).toEqual(reused);
      }
      const other = { source: "mini_app", customerId: null } as const;
      expect(await createOrder(db, input, other, NOW)).toEqual(reused);
      expect(await stockOf(db, variant.id)).toBe(4);
    }));

  it("allows three unpaid orders per phone", () =>
    withRollback(async (db) => {
      const variant = await addVariant(db, { stock: 10 });
      const admin = await addAdmin(db);
      const next = (phone: string) =>
        create(db, orderInput(variant.id, { phone }));
      const first = await placeOrder(
        db,
        orderInput(variant.id, { phone: "901112233" }),
      );
      await next("+998 90 111 22 33");
      await next("998901112233");
      const refused = failure({ code: "too_many_new_orders" });
      expect(await next("90-111-22-33")).toEqual(refused);
      expect(await stockOf(db, variant.id)).toBe(7);

      await approve(db, first.id, admin.id);
      expect(await next("901112233")).toMatchObject({ ok: true });
      expect(await next("901112233")).toEqual(refused);
    }));
});

describe("delivery time", () => {
  const day = { open: "09:00", close: "21:00" };
  const weekdays = { mon: day, tue: day, wed: day, thu: day, fri: day };
  const night = { open: "18:00", close: "02:00" };

  /** Times are written with the Tashkent offset. */
  async function pick(
    db: TestDb,
    pickupAt: string,
    now: string,
    workingHours: schema.WorkingHours | null = {
      ...weekdays,
      sat: night,
      sun: null,
    },
  ) {
    await db.update(schema.storeSettings).set({ workingHours });
    const variant = await addVariant(db);
    const result = await createOrder(
      db,
      orderInput(variant.id, { pickupAt }),
      GUEST,
      new Date(now),
    );
    return result.ok ? "ok" : result.error.code;
  }

  it.each([
    // The range: 2 hours to 30 days.
    ["2026-06-15T12:00:00+05:00", "2026-06-15T10:00:00+05:00", "ok"],
    ["2026-06-15T11:59:59+05:00", "2026-06-15T10:00:00+05:00", "pickup_too_soon"],
    ["2026-06-14T12:00:00+05:00", "2026-06-15T10:00:00+05:00", "pickup_too_soon"],
    ["2026-07-15T10:00:00+05:00", "2026-06-15T10:00:00+05:00", "ok"],
    ["2026-07-15T10:00:01+05:00", "2026-06-15T10:00:00+05:00", "pickup_too_late"],
    // Tuesday, 09:00 to 21:00.
    ["2026-06-16T08:59:59+05:00", "2026-06-15T10:00:00+05:00", "shop_closed"],
    ["2026-06-16T09:00:00+05:00", "2026-06-15T10:00:00+05:00", "ok"],
    ["2026-06-16T04:00:00Z", "2026-06-15T10:00:00+05:00", "ok"],
    ["2026-06-16T20:59:59+05:00", "2026-06-15T10:00:00+05:00", "ok"],
    ["2026-06-16T21:00:00+05:00", "2026-06-15T10:00:00+05:00", "shop_closed"],
    // Monday morning in Tashkent is still Sunday in UTC; Sunday is closed.
    ["2026-06-21T12:00:00+05:00", "2026-06-15T10:00:00+05:00", "shop_closed"],
    // Saturday is open past midnight.
    ["2026-06-20T17:59:00+05:00", "2026-06-15T10:00:00+05:00", "shop_closed"],
    ["2026-06-20T23:30:00+05:00", "2026-06-15T10:00:00+05:00", "ok"],
    ["2026-06-21T01:59:00+05:00", "2026-06-15T10:00:00+05:00", "ok"],
    ["2026-06-21T02:00:00+05:00", "2026-06-15T10:00:00+05:00", "shop_closed"],
  ])("%s ordered at %s: %s", (pickupAt, now, expected) =>
    withRollback(async (db) => {
      expect(await pick(db, pickupAt, now)).toBe(expected);
    }),
  );

  it("uses the shop's weekday, not the UTC one", () =>
    withRollback(async (db) => {
      const early = { open: "03:00", close: "12:00" };
      const onlyMonday = {
        mon: early,
        tue: null,
        wed: null,
        thu: null,
        fri: null,
        sat: null,
        sun: null,
      };
      // 22:30 UTC on Sunday is 03:30 on Monday in Tashkent.
      const now = "2026-06-15T05:00:00Z";
      expect(await pick(db, "2026-06-21T22:30:00Z", now, onlyMonday)).toBe("ok");
      expect(await pick(db, "2026-06-22T22:30:00Z", now, onlyMonday)).toBe(
        "shop_closed",
      );
    }));

  it("checks only the range while hours are not filled in", () =>
    withRollback(async (db) => {
      const now = "2026-06-15T10:00:00+05:00";
      expect(await pick(db, "2026-06-16T03:00:00+05:00", now, null)).toBe("ok");
      expect(await pick(db, "2026-06-15T10:30:00+05:00", now, null)).toBe(
        "pickup_too_soon",
      );
    }));
});

describe("the location of an order", () => {
  const HOME = { lat: 41.311081, lng: 69.240562 };

  it("is optional, and only the admin sees it", () =>
    withRollback(async (db) => {
      const { id: variantId } = await addVariant(db);
      const withPin = await placeOrder(
        db,
        orderInput(variantId, { location: HOME }),
      );
      expect((await getAdminOrder(db, withPin.id))?.location).toEqual(HOME);
      const shown = await getPublicOrder(db, withPin.publicToken);
      expect(JSON.stringify([withPin, shown])).not.toMatch(
        /41\.3|69\.2|locat|"lat|lng/i,
      );
      for (const overrides of [{}, { location: null }]) {
        const order = await placeOrder(db, orderInput(variantId, overrides));
        expect((await getAdminOrder(db, order.id))?.location).toBeNull();
      }
    }));

  it("has to be a place on earth", () =>
    withRollback(async (db) => {
      const { id: variantId } = await addVariant(db, { stock: 20 });
      for (const location of [
        { lat: 90.1, lng: 0 },
        { lat: -90.1, lng: 0 },
        { lat: 0, lng: 180.1 },
        { lat: 0, lng: -180.1 },
        { lat: 41 },
        { lat: "41", lng: "69" },
        { lat: NaN, lng: 0 },
        "41,69",
      ]) {
        expect(await create(db, orderInput(variantId, { location }))).toEqual(
          failure({ code: "invalid_input", fields: ["location"] }),
        );
      }
      for (const location of [
        { lat: 90, lng: -180 },
        { lat: 0, lng: 0 },
      ]) {
        const { id } = await placeOrder(db, orderInput(variantId, { location }));
        expect((await getAdminOrder(db, id))?.location).toEqual(location);
      }
    }));

  it("is part of what a repeat has to repeat", () =>
    withRollback(async (db) => {
      const { id: variantId } = await addVariant(db);
      const input = orderInput(variantId, { location: HOME });
      const { publicToken } = await placeOrder(db, input);
      expect(await create(db, input)).toMatchObject({
        ok: true,
        value: { publicToken, repeated: true },
      });
      for (const location of [null, undefined, { ...HOME, lat: 41.4 }]) {
        expect(await create(db, { ...input, location })).toEqual(
          failure({ code: "idempotency_key_reused" }),
        );
      }
      const without = orderInput(variantId);
      await placeOrder(db, without);
      expect(await create(db, { ...without, location: null })).toMatchObject({
        ok: true,
        value: { repeated: true },
      });
    }));
});

describe("getPublicOrder", () => {
  it("shows exactly the public fields", () =>
    withRollback(async (db) => {
      const variant = await addVariant(db);
      const admin = await addAdmin(db);
      await db
        .update(schema.storeSettings)
        .set({ address: "Toshkent", phone: "+998710000000" });
      const order = await placeOrder(
        db,
        orderInput(variant.id, {
          note: "Izoh",
          location: { lat: 41.311081, lng: 69.240562 },
        }),
      );
      await changeOrderStatus(db, {
        orderId: order.id,
        adminId: admin.id,
        to: "cancelled",
        reason: "Ichki sabab",
      });
      expect(await getPublicOrder(db, order.publicToken)).toEqual({
        orderNumber: order.orderNumber,
        orderCode: expect.stringMatching(/^[0-9a-f]{32}$/),
        status: "cancelled",
        pickupAt: new Date("2026-06-15T12:00:00Z"),
        deliveryPrice: null,
        total: 100_000,
        payment: "pending",
        rejectReason: null,
        payBefore: null,
        items: [
          {
            productName: "Test gul",
            variantLabel: "Standart",
            unitPrice: 100_000,
            quantity: 1,
          },
        ],
        shop: { phone: "+998710000000" },
        telegram: false,
      });
    }));

  it("returns null for unknown and malformed tokens", () =>
    withRollback(async (db) => {
      for (const token of [randomUUID(), "", "1", "' or 1=1", "\0", "x".repeat(9999)]) {
        expect(await getPublicOrder(db, token)).toBeNull();
      }
    }));
});

describe("changeOrderStatus", () => {
  const path: Record<OrderStatus, OrderStatus[]> = {
    new: [],
    confirmed: ["confirmed"],
    on_the_way: ["confirmed", "on_the_way"],
    delivered: ["confirmed", "on_the_way", "delivered"],
    cancelled: ["cancelled"],
  };
  const allowed = [
    "new>cancelled",
    "confirmed>on_the_way",
    "confirmed>cancelled",
    "on_the_way>delivered",
    "on_the_way>cancelled",
  ];
  const statuses = schema.orderStatus.enumValues;

  it.each(statuses.flatMap((from) => statuses.map((to) => [from, to] as const)))(
    "%s to %s",
    (from, to) =>
      withRollback(async (db) => {
        const variant = await addVariant(db);
        const admin = await addAdmin(db);
        const { id: orderId } = await placeOrder(db, orderInput(variant.id));
        // "new" is not in the type, but a stage 5 route could still pass it on.
        const change = (status: OrderStatus) =>
          changeOrderStatus(
            db,
            { orderId, adminId: admin.id, to: status, reason: "Sabab" } as never,
            NOW,
          );
        for (const step of path[from]) {
          if (step === "confirmed") await approve(db, orderId, admin.id);
          else expect(await change(step)).toMatchObject({ ok: true });
        }
        const paid = path[from].includes("confirmed");
        const historyBefore = await db.$count(schema.orderStatusHistory);

        const result = await change(to);
        const order = only(await db.select().from(schema.orders));
        const history = await db
          .select()
          .from(schema.orderStatusHistory)
          .orderBy(schema.orderStatusHistory.id);

        if (allowed.includes(`${from}>${to}`)) {
          expect(result).toEqual({ ok: true, value: { status: to } });
          expect(order.status).toBe(to);
          expect(history).toHaveLength(historyBefore + 1);
          expect(history.at(-1)).toMatchObject({
            fromStatus: from,
            toStatus: to,
            changedByAdminId: admin.id,
          });
        } else {
          expect(result).toEqual(
            failure(
              from === "new" && to === "confirmed"
                ? { code: "payment_required" }
                : { code: "invalid_transition", from },
            ),
          );
          expect(order.status).toBe(from);
          expect(history).toHaveLength(historyBefore);
        }

        const cancelled = order.status === "cancelled";
        expect(await stockOf(db, variant.id)).toBe(cancelled ? 5 : 4);
        expect(order.cancelReason).toBe(cancelled ? "Sabab" : null);
        expect(only(await db.select().from(schema.payments))).toMatchObject({
          orderId,
          provider: "card_p2p",
          amount: 100_000,
          // Only money that has come goes back.
          status: !paid ? "pending" : cancelled ? "refund_due" : "paid",
          paidAt: paid ? NOW : null,
        });
      }),
  );

  it("needs a reason to cancel, and an existing order", () =>
    withRollback(async (db) => {
      const variant = await addVariant(db);
      const admin = await addAdmin(db);
      const { id: orderId } = await placeOrder(db, orderInput(variant.id));
      const cancel = { orderId, adminId: admin.id, to: "cancelled" } as const;
      for (const reason of ["", "  ", "x".repeat(301)]) {
        expect(await changeOrderStatus(db, { ...cancel, reason })).toEqual(
          failure({ code: "invalid_cancel_reason" }),
        );
      }
      expect(
        await changeOrderStatus(db, { ...cancel, orderId: 0, reason: "Sabab" }),
      ).toEqual(failure({ code: "order_not_found" }));
      expect(await stockOf(db, variant.id)).toBe(4);
    }));

  it("cancels an order whose product was deleted", () =>
    withRollback(async (db) => {
      const kept = await addVariant(db);
      const deleted = await addVariant(db);
      const admin = await addAdmin(db);
      const { id: orderId } = await placeOrder(
        db,
        orderInput(0, {
          items: [
            { variantId: kept.id, quantity: 2 },
            { variantId: deleted.id, quantity: 1 },
          ],
          total: 300_000,
        }),
      );
      await db
        .delete(schema.products)
        .where(eq(schema.products.id, deleted.productId));
      expect(
        await changeOrderStatus(db, {
          orderId,
          adminId: admin.id,
          to: "cancelled",
          reason: "Sabab",
        }),
      ).toMatchObject({ ok: true });
      expect(await stockOf(db, kept.id)).toBe(5);
    }));
});
