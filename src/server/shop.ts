import { z } from "zod";
import type { Db } from "@/db/client";
import { storeSettings, type WorkingHours } from "@/db/schema";
import {
  invalidPaths,
  MAX_PRICE,
  phone,
  singleLine,
  type InvalidInput,
} from "./input";
import { fail, ok, type Result } from "./result";

export type ShopInfo = {
  phone: string | null;
  workingHours: WorkingHours | null;
  timezone: string;
  /** 0 is free; null is agreed by phone and paid to the courier. */
  deliveryPrice: number | null;
};

/** Null contacts are the ones the owner has not filled in yet. */
export async function getShopInfo(db: Db): Promise<ShopInfo> {
  const [shop] = await db
    .select({
      phone: storeSettings.phone,
      workingHours: storeSettings.workingHours,
      timezone: storeSettings.timezone,
      deliveryPrice: storeSettings.deliveryPrice,
    })
    .from(storeSettings);
  if (!shop) throw new Error("store_settings has no row");
  return shop;
}

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
/**
 * Closing earlier than opening means after midnight, see `pickup.ts`. Equal
 * times would mean all day, which only "00:00" to "00:00" says on purpose.
 */
const openHours = z
  .object({ open: time, close: time })
  .refine(({ open, close }) => close !== open || open === "00:00");

/** One day. Any mistake is reported for the whole day, which is one form row. */
const day = z.unknown().transform((value, context) => {
  if (value === null) return null;
  const parsed = openHours.safeParse(value);
  if (parsed.success) return parsed.data;
  context.addIssue({ code: "custom", message: "Not opening hours" });
  return z.NEVER;
});

/** Only the form is checked; whose card it is, nobody can tell. */
const cardNumber = z
  .string()
  .transform((value) => value.replace(/\s/g, ""))
  .pipe(z.string().regex(/^\d{16}$/));

const settingsInput = z.object({
  phone,
  workingHours: z.object({
    mon: day,
    tue: day,
    wed: day,
    thu: day,
    fri: day,
    sat: day,
    sun: day,
  }),
  deliveryPrice: z.int().min(0).max(MAX_PRICE).nullable(),
  cardNumber: cardNumber.nullable(),
  cardHolder: singleLine(2, 60).nullable(),
});

export async function saveSettings(
  db: Db,
  input: unknown,
): Promise<Result<{ status: "ok" }, InvalidInput>> {
  const parsed = settingsInput.safeParse(input);
  if (!parsed.success) return fail(invalidPaths(parsed.error));
  await db.update(storeSettings).set(parsed.data);
  return ok({ status: "ok" });
}
