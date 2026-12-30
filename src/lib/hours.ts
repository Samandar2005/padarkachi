import type { Weekday, WorkingHours } from "@/db/schema";
import { messages } from "@/messages";

const DAYS: Weekday[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

/** Neighbouring days with the same hours share a row: "Du – Ju, 09:00 – 21:00". */
export function describeHours(
  workingHours: WorkingHours,
): { days: string; hours: string }[] {
  const { everyDay, closed, weekdaysShort } = messages.shop;
  const text = (day: Weekday) => {
    const hours = workingHours[day];
    return hours ? `${hours.open} – ${hours.close}` : closed;
  };
  const groups: { from: number; to: number; hours: string }[] = [];
  DAYS.forEach((day, index) => {
    const last = groups.at(-1);
    if (last?.hours === text(day)) last.to = index;
    else groups.push({ from: index, to: index, hours: text(day) });
  });
  if (groups.length === 1 && groups[0]) {
    return [{ days: everyDay, hours: groups[0].hours }];
  }
  return groups.map(({ from, to, hours }) => ({
    days:
      from === to
        ? (weekdaysShort[from] ?? "")
        : `${weekdaysShort[from]} – ${weekdaysShort[to]}`,
    hours,
  }));
}
