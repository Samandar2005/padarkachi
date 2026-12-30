import { describe, expect, it } from "vitest";
import * as schema from "@/db/schema";
import {
  deleteCategory,
  listAdminCategories,
  orderCategories,
  saveCategory,
} from "@/server/admin-categories";
import { saveProduct } from "@/server/admin-products";
import { getPaymentCard } from "@/server/payment-card";
import { getShopInfo, saveSettings } from "@/server/shop";
import { productInput, untilBlocked, tempUploadDir } from "./admin-fixtures";
import { addProduct, only } from "./fixtures";
import { withCommits, withRollback, type TestDb } from "./test-db";

await tempUploadDir();

async function add(db: TestDb, name: string, isActive = true) {
  const result = await saveCategory(db, null, { name, isActive });
  if (!result.ok) throw new Error(`Refused: ${result.error.code}`);
  return result.value.id;
}

const slugs = async (db: TestDb) =>
  (
    await db
      .select({ slug: schema.categories.slug })
      .from(schema.categories)
      .orderBy(schema.categories.id)
  ).map((row) => row.slug);

const refused = (error: object) => ({ ok: false, error });

describe("saveCategory", () => {
  it("adds to the end of the list and counts hidden products too", () =>
    withRollback(async (db) => {
      const { category } = await addProduct(db, { isActive: false });
      const flowers = await add(db, "  Gullar ");
      const toys = await add(db, "O'yinchoqlar", false);
      expect(await listAdminCategories(db)).toEqual([
        {
          id: category.id,
          name: "Test",
          sortOrder: 0,
          isActive: true,
          productCount: 1,
        },
        {
          id: flowers,
          name: "Gullar",
          sortOrder: 1,
          isActive: true,
          productCount: 0,
        },
        {
          id: toys,
          name: "O'yinchoqlar",
          sortOrder: 2,
          isActive: false,
          productCount: 0,
        },
      ]);
      expect((await slugs(db)).slice(1)).toEqual(["gullar", "oyinchoqlar"]);
    }));

  it("keeps the slug when the name changes", () =>
    withRollback(async (db) => {
      const id = await add(db, "Gullar");
      expect(
        await saveCategory(db, id, { name: "Guldastalar", isActive: false }),
      ).toEqual({ ok: true, value: { id } });
      expect(only(await listAdminCategories(db))).toMatchObject({
        name: "Guldastalar",
        isActive: false,
      });
      expect(await slugs(db)).toEqual(["gullar"]);
      await add(db, "Gullar");
      expect(await slugs(db)).toEqual(["gullar", "gullar-2"]);
    }));

  it("refuses bad input and unknown ids", () =>
    withRollback(async (db) => {
      expect(await saveCategory(db, null, { name: "a" })).toEqual(
        refused({ code: "invalid_input", fields: ["name", "isActive"] }),
      );
      for (const id of [1, 0, NaN, 2 ** 31]) {
        const error = refused({ code: "category_not_found" });
        expect(
          await saveCategory(db, id, { name: "Gullar", isActive: true }),
        ).toEqual(error);
        expect(await deleteCategory(db, id)).toEqual(error);
      }
    }));
});

describe("orderCategories", () => {
  it("takes exactly the ids there are", () =>
    withRollback(async (db) => {
      const a = await add(db, "Bir A");
      const b = await add(db, "Ikki");
      const c = await add(db, "Uch");
      expect(await orderCategories(db, { ids: [c, a, b] })).toEqual({
        ok: true,
        value: { status: "ok" },
      });
      const order = async () =>
        (await listAdminCategories(db)).map((category) => category.id);
      expect(await order()).toEqual([c, a, b]);

      for (const ids of [[a, b], [], [a, b, c, c + 1], [a, b, c + 1]]) {
        expect(await orderCategories(db, { ids })).toEqual(
          refused({ code: "categories_changed" }),
        );
      }
      for (const ids of [[a, a, b], ["1"], null, [2 ** 31]]) {
        expect(await orderCategories(db, { ids })).toMatchObject(
          refused({ code: "invalid_input" }),
        );
      }
      expect(await order()).toEqual([c, a, b]);
    }));
});

describe("deleteCategory", () => {
  it("deletes only an empty one", () =>
    withRollback(async (db) => {
      const { category } = await addProduct(db, { isActive: false });
      const empty = await add(db, "Gullar");
      expect(await deleteCategory(db, category.id)).toEqual(
        refused({ code: "category_not_empty" }),
      );
      expect(await deleteCategory(db, empty)).toEqual({
        ok: true,
        value: { id: empty },
      });
      expect(await listAdminCategories(db)).toHaveLength(1);
    }));

  it("waits for a product that is being added", () =>
    withCommits(async (db) => {
      const id = await add(db, "Gullar");
      let waiting: ReturnType<typeof deleteCategory> | undefined;
      await db.transaction(async (tx) => {
        expect((await saveProduct(tx, null, productInput(id))).ok).toBe(true);
        waiting = deleteCategory(db, id);
        await untilBlocked(db);
      });
      expect(await waiting).toEqual(refused({ code: "category_not_empty" }));
    }));

  it("makes a product that waited name the missing category", () =>
    withCommits(async (db) => {
      const id = await add(db, "Gullar");
      let waiting: ReturnType<typeof saveProduct> | undefined;
      await db.transaction(async (tx) => {
        expect((await deleteCategory(tx, id)).ok).toBe(true);
        waiting = saveProduct(db, null, productInput(id));
        await untilBlocked(db);
      });
      expect(await waiting).toEqual(
        refused({ code: "invalid_input", fields: ["categoryId"] }),
      );
    }));
});

describe("at the same time", () => {
  it("categories with one name get their own slug and place", () =>
    withCommits(async (db) => {
      await Promise.all(Array.from({ length: 8 }, () => add(db, "Gullar")));
      expect(new Set(await slugs(db)).size).toBe(8);
      const places = (await listAdminCategories(db)).map(
        (category) => category.sortOrder,
      );
      expect(places).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    }));
});

describe("saveSettings", () => {
  const open = { open: "09:00", close: "21:00" };
  const week = {
    mon: open,
    tue: open,
    wed: open,
    thu: open,
    fri: open,
    sat: open,
    sun: null,
  };

  it("saves the phone in one form, and the hours", () =>
    withRollback(async (db) => {
      await db.update(schema.storeSettings).set({ address: "Eski manzil" });
      expect(
        await saveSettings(db, {
          phone: "90 123-45-67",
          workingHours: week,
          deliveryPrice: 30_000,
          cardNumber: "9860 1234 1234 1234",
          cardHolder: " ALI  VALIYEV ",
          address: "Yangi",
          timezone: "UTC",
        }),
      ).toEqual({ ok: true, value: { status: "ok" } });
      expect(await getShopInfo(db)).toEqual({
        phone: "+998901234567",
        workingHours: week,
        timezone: "Asia/Tashkent",
        deliveryPrice: 30_000,
      });
      expect(await getPaymentCard(db)).toEqual({
        number: "9860123412341234",
        holder: "ALI VALIYEV",
      });
      expect(only(await db.select().from(schema.storeSettings)).address).toBe(
        "Eski manzil",
      );
    }));

  it("allows closing after midnight and being open all day", () =>
    withRollback(async (db) => {
      const workingHours = {
        ...week,
        fri: { open: "10:00", close: "02:00" },
        sat: { open: "00:00", close: "00:00" },
      };
      expect(
        await saveSettings(db, {
          phone: "901234567",
          workingHours,
          deliveryPrice: null,
          cardNumber: null,
          cardHolder: null,
        }),
      ).toEqual({ ok: true, value: { status: "ok" } });
      expect((await getShopInfo(db)).workingHours).toEqual(workingHours);
    }));

  it("names the day that is wrong or missing", () =>
    withRollback(async (db) => {
      const sixDays: Partial<typeof week> = { ...week };
      delete sixDays.sun;
      const fields = async (workingHours: unknown, phone = "901234567") => {
        const result = await saveSettings(db, {
          phone,
          workingHours,
          deliveryPrice: null,
          cardNumber: null,
          cardHolder: null,
        });
        return result.ok ? null : result.error.fields;
      };
      expect(await fields(week, "12")).toEqual(["phone"]);
      expect(await fields(sixDays)).toEqual(["workingHours.sun"]);
      expect(await fields(null)).toEqual(["workingHours"]);
      for (const bad of [
        { open: "09:00", close: "09:00" },
        { open: "9:00", close: "21:00" },
        { open: "09:00", close: "24:00" },
        { open: "09:00", close: "21:60" },
        { open: "09:00" },
        "09:00",
      ]) {
        expect(await fields({ ...week, mon: bad, fri: bad })).toEqual([
          "workingHours.mon",
          "workingHours.fri",
        ]);
      }
      expect((await getShopInfo(db)).workingHours).toBeNull();
    }));
});
