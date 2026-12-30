import { describe, expect, it } from "vitest";
import type { WorkingHours } from "@/db/schema";
import { checkPickup, pickupDays } from "@/server/pickup";
import { NOW } from "./fixtures";

const day = { open: "09:00", close: "21:00" };
const workingHours: WorkingHours = {
  mon: day,
  tue: day,
  wed: null,
  thu: { open: "20:00", close: "01:00" },
  fri: day,
  sat: day,
  sun: day,
};
const shop = { workingHours, timezone: "Asia/Tashkent" };

describe("offered pickup times", () => {
  it("start after the preparation time and stay within working hours", () => {
    const days = pickupDays(NOW, shop);
    const [monday, tuesday, thursday] = days;
    // 10:00 now, plus two hours to prepare, plus time for the form.
    expect(monday).toMatchObject({ date: "2026-06-15", weekday: 0 });
    expect(monday?.slots[0]).toEqual({
      time: "12:30",
      at: "2026-06-15T07:30:00.000Z",
    });
    expect(monday?.slots.at(-1)?.time).toBe("20:30");
    expect(tuesday?.slots[0]?.time).toBe("09:00");
    // Closed on Wednesday; Thursday runs on past midnight.
    expect(thursday).toMatchObject({ date: "2026-06-18", weekday: 3 });
    expect(thursday?.slots.map((slot) => slot.time)).toEqual([
      "20:00", "20:30", "21:00", "21:30", "22:00", "22:30", "23:00", "23:30",
    ]);
    expect(days[3]?.slots[0]?.time).toBe("00:00");
  });

  it("are all accepted by the order check", () => {
    for (const { at } of pickupDays(NOW, shop).flatMap((d) => d.slots)) {
      expect(checkPickup(new Date(at), NOW, shop)).toBeNull();
    }
  });

  it("are empty when the shop is always closed", () => {
    const closed = Object.fromEntries(
      Object.keys(workingHours).map((key) => [key, null]),
    ) as WorkingHours;
    expect(pickupDays(NOW, { ...shop, workingHours: closed })).toEqual([]);
  });
});
