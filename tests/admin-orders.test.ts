import { inArray } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import * as schema from "@/db/schema";
import {
  getAdminOrder,
  listAdminOrders,
  submitOrderStatus,
} from "@/server/admin-orders";
import { deleteProduct } from "@/server/admin-products";
import { changeOrderStatus, type OrderStatus } from "@/server/orders";
import {
  addAdmin,
  addProduct,
  addVariant,
  approve,
  only,
  orderInput,
  placeOrder,
  stockOf,
} from "./fixtures";
import { withRollback, type TestDb } from "./test-db";

/** Moves a new order along the usual way up to `status`. */
async function moveTo(
  db: TestDb,
  orderId: number,
  adminId: number,
  status: OrderStatus,
) {
  if (status === "cancelled") {
    const reason = "Mijoz rad etdi";
    return changeOrderStatus(db, { orderId, adminId, to: status, reason });
  }
  await approve(db, orderId, adminId);
  if (status === "confirmed") return;
  for (const to of ["on_the_way", "delivered"] as const) {
    await changeOrderStatus(db, { orderId, adminId, to });
    if (to === status) return;
  }
}

describe("listAdminOrders", () => {
  it("filters, counts and puts what is due first on top", () =>
    withRollback(async (db) => {
      const { id: adminId } = await addAdmin(db);
      const variant = await addVariant(db, { stock: 100 });
      const place = async (pickupAt: string, status?: OrderStatus) => {
        const { id } = await placeOrder(db, orderInput(variant.id, { pickupAt }));
        if (status) await moveTo(db, id, adminId, status);
        return id;
      };
      const late = await place("2026-06-17T12:00:00Z");
      const soon = await place("2026-06-15T12:00:00Z");
      const onTheWay = await place("2026-06-16T12:00:00Z", "on_the_way");
      const gone = await place("2026-06-16T13:00:00Z", "cancelled");
      const ids = async (query?: Parameters<typeof listAdminOrders>[1]) =>
        (await listAdminOrders(db, query)).items.map((item) => item.id);

      expect(await ids({ status: "new" })).toEqual([soon, late]);
      expect(await ids({ status: "on_the_way" })).toEqual([onTheWay]);
      expect(await ids({ status: "cancelled" })).toEqual([gone]);
      expect(await ids({ status: "delivered" })).toEqual([]);
      expect(await ids()).toEqual([gone, onTheWay, soon, late]);
      expect(await listAdminOrders(db, { status: "on_the_way" })).toMatchObject({
        total: 1,
        page: 1,
        pageCount: 1,
        counts: {
          new: 2,
          confirmed: 0,
          on_the_way: 1,
          delivered: 0,
          cancelled: 1,
        },
      });
    }));

  it("counts pieces", () =>
    withRollback(async (db) => {
      const one = await addVariant(db);
      const two = await addVariant(db);
      const input = orderInput(0, {
        items: [
          { variantId: one.id, quantity: 2 },
          { variantId: two.id, quantity: 1 },
        ],
        total: 300_000,
      });
      const { id, orderNumber } = await placeOrder(db, input);
      expect(only((await listAdminOrders(db)).items)).toEqual({
        id,
        orderNumber,
        status: "new",
        customerName: "Test mijoz",
        phone: input.phone,
        pickupAt: new Date("2026-06-15T12:00:00Z"),
        createdAt: expect.any(Date),
        total: 300_000,
        payment: "pending",
        itemCount: 3,
      });
    }));

  it("finds by number, phone and name", () =>
    withRollback(async (db) => {
      const variant = await addVariant(db);
      const ali = await placeOrder(
        db,
        orderInput(variant.id, {
          name: "Ali G'aniyev",
          phone: "+998935550011",
        }),
      );
      const vali = await placeOrder(
        db,
        orderInput(variant.id, { name: "Vali_100%", phone: "+998977770022" }),
      );
      const find = async (search: string) =>
        (await listAdminOrders(db, { search })).items
          .map((item) => item.id)
          .sort((a, b) => a - b);

      expect(await find(String(ali.orderNumber))).toContain(ali.id);
      expect(await find(`#${vali.orderNumber}`)).toEqual([vali.id]);
      expect(await find("93 555-00")).toEqual([ali.id]);
      expect(await find("+998 (93) 555 00 11")).toEqual([ali.id]);
      expect(await find("8 93 555 00 11")).toEqual([ali.id]);
      expect(await find("0022")).toEqual([vali.id]);
      expect(await find("g‘aniyev ali")).toEqual([ali.id]);
      expect(await find("i_1")).toEqual([vali.id]);
      expect(await find("%")).toEqual([vali.id]);
      expect(await find(" \u0000 ")).toEqual([ali.id, vali.id]);
      for (const nothing of ["Salim", "()", "999999999999999", "2147483648"]) {
        expect(await find(nothing)).toEqual([]);
      }
    }));

  it("goes to the last page when there are fewer", () =>
    withRollback(async (db) => {
      const variant = await addVariant(db, { stock: 100 });
      for (let i = 0; i < 31; i++) await placeOrder(db, orderInput(variant.id));
      const second = await listAdminOrders(db, { page: 2 });
      expect(second).toMatchObject({ total: 31, page: 2, pageCount: 2 });
      expect(second.items).toHaveLength(1);
      expect(await listAdminOrders(db, { page: 50 })).toEqual(second);
      expect((await listAdminOrders(db, { page: NaN })).page).toBe(1);
    }));
});

describe("getAdminOrder", () => {
  it("shows everything, with the history and what can come next", () =>
    withRollback(async (db) => {
      const { id: adminId } = await addAdmin(db);
      const { product, variants } = await addProduct(db);
      const { id } = await placeOrder(
        db,
        orderInput(only(variants).id, { note: "Izoh", cardText: "Tabrik" }),
      );
      expect(await getAdminOrder(db, id)).toMatchObject({
        id,
        status: "new",
        note: "Izoh",
        cardText: "Tabrik",
        cancelReason: null,
        deliveryAddress: "Chilonzor 5, 12-uy, 34-xonadon",
        deliveryPrice: null,
        payment: "pending",
        receipts: [],
        items: [
          {
            productName: "Test gul",
            variantLabel: "Standart",
            unitPrice: 100_000,
            quantity: 1,
            productId: product.id,
          },
        ],
        history: [{ status: "new", by: null }],
        nextStatuses: ["cancelled"],
      });

      await moveTo(db, id, adminId, "cancelled");
      expect(await getAdminOrder(db, id)).toMatchObject({
        cancelReason: "Mijoz rad etdi",
        history: [
          { status: "new", at: expect.any(Date), by: null },
          { status: "cancelled", at: expect.any(Date), by: "Test admin" },
        ],
        nextStatuses: [],
      });
    }));

  it("still shows an item whose product is gone", () =>
    withRollback(async (db) => {
      const { product, variants } = await addProduct(db);
      const { id } = await placeOrder(db, orderInput(only(variants).id));
      // The panel refuses this; someone can still do it in the database.
      expect((await deleteProduct(db, product.id)).ok).toBe(false);
      await db.delete(schema.products).where(inArray(schema.products.id, [product.id]));
      expect((await getAdminOrder(db, id))?.items).toMatchObject([
        { productName: "Test gul", productId: null },
      ]);
    }));

  it("is null for an unknown id", () =>
    withRollback(async (db) => {
      for (const id of [1, 0, -5, 1.5, NaN, Infinity, 2 ** 31]) {
        expect(await getAdminOrder(db, id)).toBeNull();
      }
    }));
});

describe("submitOrderStatus", () => {
  it("goes through the statuses and explains refusals", () =>
    withRollback(async (db) => {
      const { id: adminId } = await addAdmin(db);
      const variant = await addVariant(db);
      const { id: orderId } = await placeOrder(db, orderInput(variant.id));
      const submit = (input: unknown) =>
        submitOrderStatus(db, { orderId, adminId }, input);
      const refused = (error: object) => ({ ok: false, error });

      for (const input of [null, {}, { to: "new" }, { to: "x" }, []]) {
        expect(await submit(input)).toMatchObject(
          refused({ code: "invalid_input" }),
        );
      }
      for (const reason of [undefined, "", "  ", 5, "x".repeat(301)]) {
        expect(await submit({ to: "cancelled", reason })).toEqual(
          refused({ code: "invalid_cancel_reason" }),
        );
      }
      expect(await submit({ to: "on_the_way" })).toEqual(
        refused({ code: "invalid_transition", from: "new" }),
      );
      expect(await submit({ to: "confirmed" })).toEqual(
        refused({ code: "payment_required" }),
      );
      await approve(db, orderId, adminId);
      expect(await submit({ to: "confirmed" })).toEqual(
        refused({ code: "invalid_transition", from: "confirmed" }),
      );
      // Whose change it is comes from the session only.
      expect(await submit({ to: "on_the_way", adminId: 999 })).toEqual({
        ok: true,
        value: { status: "on_the_way" },
      });
      expect(await submit({ to: "cancelled", reason: " Sabab " })).toEqual({
        ok: true,
        value: { status: "cancelled" },
      });
      expect(await stockOf(db, variant.id)).toBe(5);
      expect((await getAdminOrder(db, orderId))?.cancelReason).toBe("Sabab");
    }));
});
