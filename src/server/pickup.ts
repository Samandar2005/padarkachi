import type { Weekday, WorkingHours } from "@/db/schema";

const HOUR = 60 * 60 * 1000;
/** To see the money, prepare the gift and bring it. */
const MIN_AHEAD = 2 * HOUR;
const MAX_AHEAD = 30 * 24 * HOUR;

const WEEKDAYS: Weekday[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

export type PickupProblem = {
  code: "pickup_too_soon" | "pickup_too_late" | "shop_closed";
};

// Creating a formatter is slow, and listing the times asks for hundreds.
const formatters = new Map<string, Intl.DateTimeFormat>();

function shopFormatter(timeZone: string) {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      weekday: "short",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

/** What a clock and a calendar in the shop show; weekday 0 is Monday. */
export function shopClock(instant: Date, timeZone: string) {
  const parts = shopFormatter(timeZone).formatToParts(instant);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((candidate) => candidate.type === type)?.value ?? "";
  return {
    day: WEEKDAYS.indexOf(part("weekday").toLowerCase() as Weekday),
    date: `${part("year")}-${part("month")}-${part("day")}`,
    time: `${part("hour")}:${part("minute")}`,
  };
}

/**
 * Open from `open` up to, but not including, `close`. When `close` is not later
 * than `open`, the shop closes after midnight ("00:00" to "00:00" is all day).
 */
function isOpen(hours: WorkingHours, timeZone: string, instant: Date) {
  const { day, time } = shopClock(instant, timeZone);
  const hoursOn = (index: number) => hours[WEEKDAYS[index % 7] as Weekday];

  const today = hoursOn(day);
  if (today && time >= today.open) {
    if (time < today.close || today.close <= today.open) return true;
  }
  const yesterday = hoursOn(day + 6);
  return (
    !!yesterday && yesterday.close <= yesterday.open && time < yesterday.close
  );
}

export function checkPickup(
  pickupAt: Date,
  now: Date,
  shop: { workingHours: WorkingHours | null; timezone: string },
): PickupProblem | null {
  const ahead = pickupAt.getTime() - now.getTime();
  if (ahead < MIN_AHEAD) return { code: "pickup_too_soon" };
  if (ahead > MAX_AHEAD) return { code: "pickup_too_late" };
  if (shop.workingHours && !isOpen(shop.workingHours, shop.timezone, pickupAt)) {
    return { code: "shop_closed" };
  }
  return null;
}

const SLOT = 30 * 60 * 1000;
/** Time to fill in the form before the first offered slot gets too close. */
const FORM_TIME = 15 * 60 * 1000;
const DAYS_OFFERED = 14;

export type PickupDay = {
  /** "2026-06-15", in shop time. */
  date: string;
  /** 0 is Monday. */
  weekday: number;
  slots: { time: string; at: string }[];
};

/** Every half hour the shop is open during the next two weeks. */
export function pickupDays(
  now: Date,
  shop: { workingHours: WorkingHours | null; timezone: string },
): PickupDay[] {
  const days = new Map<string, PickupDay>();
  const first =
    Math.ceil((now.getTime() + MIN_AHEAD + FORM_TIME) / SLOT) * SLOT;
  const last = now.getTime() + DAYS_OFFERED * 24 * HOUR;
  for (let time = first; time <= last; time += SLOT) {
    const at = new Date(time);
    if (shop.workingHours && !isOpen(shop.workingHours, shop.timezone, at)) {
      continue;
    }
    const clock = shopClock(at, shop.timezone);
    let day = days.get(clock.date);
    if (!day) {
      day = { date: clock.date, weekday: clock.day, slots: [] };
      days.set(clock.date, day);
    }
    day.slots.push({ time: clock.time, at: at.toISOString() });
  }
  return [...days.values()];
}
