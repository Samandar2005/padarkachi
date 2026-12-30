import { messages } from "@/messages";
import { shopClock } from "@/server/pickup";

const DAY = 24 * 60 * 60 * 1000;

/** "Bugun, 18:00" or "8-yanvar, 18:00", by the shop's clock. */
export function formatWhen(
  instant: Date,
  timeZone: string,
  now = new Date(),
): string {
  const { date, time } = shopClock(instant, timeZone);
  const today = shopClock(now, timeZone).date;
  const [year = "", month = "", day = ""] = date.split("-");
  let name = messages.cart.date(
    Number(day),
    messages.shop.months[Number(month) - 1] ?? month,
  );
  if (date === today) name = messages.cart.today;
  else if (date === shopClock(new Date(now.getTime() + DAY), timeZone).date) {
    name = messages.cart.tomorrow;
  } else if (year !== today.slice(0, 4)) name += ` ${year}`;
  return `${name}, ${time}`;
}

/** "+998901234567" becomes "+998 90 123 45 67". */
export function formatPhone(phone: string): string {
  return phone.replace(
    /^(\+998)(\d{2})(\d{3})(\d{2})(\d{2})$/,
    "$1 $2 $3 $4 $5",
  );
}

/** One value of an address parameter. */
export function param(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
}

/** A positive number from the address, or undefined. */
export function idParam(value: string | string[] | undefined): number | undefined {
  const text = param(value);
  return /^[1-9]\d{0,8}$/.test(text) ? Number(text) : undefined;
}
