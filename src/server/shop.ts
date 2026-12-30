import type { Db } from "@/db/client";
import { storeSettings, type WorkingHours } from "@/db/schema";

export type ShopInfo = {
  address: string | null;
  phone: string | null;
  workingHours: WorkingHours | null;
  timezone: string;
};

/** Null fields are the ones the owner has not filled in yet. */
export async function getShopInfo(db: Db): Promise<ShopInfo> {
  const [shop] = await db
    .select({
      address: storeSettings.address,
      phone: storeSettings.phone,
      workingHours: storeSettings.workingHours,
      timezone: storeSettings.timezone,
    })
    .from(storeSettings);
  if (!shop) throw new Error("store_settings has no row");
  return shop;
}
