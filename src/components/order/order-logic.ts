import { MAX_CARD_TEXT } from "@/lib/cart-limits";
import { formatPrice } from "@/lib/format";
import { messages } from "@/messages";
import type { CartItem, LineProblem, QuotedLine } from "@/server/cart";
import type { CreateOrderError, OrderStatus } from "@/server/orders";
import type { OrderLocation, PaymentState } from "@/server/admin-types";

// Everything about ordering that needs neither React nor the browser.

export const MAX_NAME = 60;
export const MAX_NOTE = 500;
export const MIN_ADDRESS = 5;
export const MAX_ADDRESS = 300;

const text = messages.cart;

/* What the customer typed. The server has the last word, by the same rules. */

/** One line, 2 to 60 characters; null when it is not usable. */
export function readName(input: string): string | null {
  const name = input.replace(/\s+/g, " ").trim();
  return name.length >= 2 && name.length <= MAX_NAME ? name : null;
}

/** A few lines, with neither gaps nor empty ones between them. */
const readAddress = (input: string): string =>
  input
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n[ \n]*/g, "\n")
    .trim();

/** `90 123-45-67`, `8 (90) 123 45 67` and the like become `+998901234567`. */
export function readPhone(input: string): string | null {
  const compact = input.replace(/[\s().\-\u2010-\u2015\u2212]/g, "");
  const match = /^(?:\+998|00998|998|8)?([2-9]\d{8})$/.exec(compact);
  return match ? `+998${match[1]}` : null;
}

export type Field =
  | "name"
  | "phone"
  | "deliveryAddress"
  | "pickupAt"
  | "cardText"
  | "note";
export type FieldErrors = Partial<Record<Field, string>>;

/** From top to bottom, the order in which wrong fields get the focus. */
export const FIELDS: Field[] = [
  "name",
  "phone",
  "deliveryAddress",
  "pickupAt",
  "cardText",
  "note",
];

export const FIELD_ERRORS: Record<Field, string> = {
  name: text.nameWrong,
  phone: text.phoneWrong,
  deliveryAddress: text.addressWrong(MIN_ADDRESS, MAX_ADDRESS),
  pickupAt: text.timeWrong,
  cardText: text.textWrong(MAX_CARD_TEXT),
  note: text.textWrong(MAX_NOTE),
};

export type FormInput = Record<Field, string>;

/** The usable values, or the fields to correct. */
export function readForm(
  input: FormInput,
): { ok: true; value: FormInput } | { ok: false; fields: Field[] } {
  const name = readName(input.name);
  const phone = readPhone(input.phone);
  const deliveryAddress = readAddress(input.deliveryAddress);
  const cardText = input.cardText.trim();
  const note = input.note.trim();
  const wrong: Record<Field, boolean> = {
    name: name === null,
    phone: phone === null,
    deliveryAddress:
      deliveryAddress.length < MIN_ADDRESS ||
      deliveryAddress.length > MAX_ADDRESS,
    pickupAt: input.pickupAt === "",
    cardText: cardText.length > MAX_CARD_TEXT,
    note: note.length > MAX_NOTE,
  };
  if (name === null || phone === null || FIELDS.some((field) => wrong[field])) {
    return { ok: false, fields: FIELDS.filter((field) => wrong[field]) };
  }
  return {
    ok: true,
    value: {
      name,
      phone,
      deliveryAddress,
      pickupAt: input.pickupAt,
      cardText,
      note,
    },
  };
}

/* One submit and its key. */

export type OrderContent = FormInput & {
  items: CartItem[];
  total: number;
  location: OrderLocation | null;
};

export type Attempt = {
  key: string;
  content: OrderContent;
  /** It was sent, and no answer has told yet whether an order was made. */
  uncertain: boolean;
};

const fingerprint = ({ items, ...content }: OrderContent) =>
  JSON.stringify([
    FIELDS.map((field) => content[field]),
    content.total,
    items
      .map((item) => [item.variantId, item.quantity])
      .sort(([a = 0], [b = 0]) => a - b),
    content.location && [content.location.lat, content.location.lng],
  ]);

/** The same content keeps its key, so the server finds the first order. */
export function attemptFor(
  content: OrderContent,
  previous: Attempt | null,
  newKey: () => string,
): Attempt {
  return previous && fingerprint(previous.content) === fingerprint(content)
    ? previous
    : { key: newKey(), content, uncertain: false };
}

function parseObject(json: string | null): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(json ?? "");
    return typeof value === "object" && value !== null ? { ...value } : {};
  } catch {
    return {};
  }
}

const isText = (value: unknown) => typeof value === "string";

/** Six decimals are about ten centimetres; null for anything but a place. */
export function readLocation(value: unknown): OrderLocation | null {
  const { lat, lng } = (value ?? {}) as Partial<OrderLocation>;
  const round = (degrees: number) => Math.round(degrees * 1e6) / 1e6;
  return typeof lat === "number" &&
    typeof lng === "number" &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180
    ? { lat: round(lat), lng: round(lng) }
    : null;
}

/** The place on Yandex Maps, which takes the longitude first. */
export const mapUrl = ({ lat, lng }: OrderLocation): string =>
  `https://yandex.uz/maps/?pt=${lng},${lat}&z=17&l=map`;

/** Null for anything that is not an attempt saved by this version. */
export function parseAttempt(json: string | null): Attempt | null {
  const saved = parseObject(json) as Partial<Attempt>;
  const content = saved.content as Partial<OrderContent> | undefined;
  return isText(saved.key) &&
    typeof saved.uncertain === "boolean" &&
    typeof content?.total === "number" &&
    Array.isArray(content.items) &&
    FIELDS.every((field) => isText(content[field]))
    ? // One saved before locations has none.
      ({
        ...saved,
        content: { ...content, location: readLocation(content.location) },
      } as Attempt)
    : null;
}

export type Draft = Omit<FormInput, "cardText"> & {
  location: OrderLocation | null;
};

export function parseDraft(json: string | null): Draft {
  const saved = parseObject(json);
  const read = (field: Exclude<keyof Draft, "location">) => {
    const value = saved[field];
    return typeof value === "string" ? value : "";
  };
  return {
    name: read("name"),
    phone: read("phone"),
    deliveryAddress: read("deliveryAddress"),
    pickupAt: read("pickupAt"),
    note: read("note"),
    location: readLocation(saved.location),
  };
}

/* What the API answered and what to do about it. */

export type OrderProblem =
  | CreateOrderError
  | { code: "rate_limited"; retryAfterSeconds?: number }
  /** The Mini App has been open for too long, or is not Telegram at all. */
  | { code: "telegram_login_failed" }
  | { code: "internal_error" }
  /** No network, a timeout, or something that is not our API. */
  | { code: "no_answer" };

export type NextStep = {
  /** Where the customer continues. */
  focus: "notice" | "time" | "lines";
  /**
   * Whether this attempt may have made an order: `no` by the server's word,
   * `maybe`, or `as_before` when the server did not look at the order at all.
   */
  ordered: "no" | "maybe" | "as_before";
  action?: "quote" | "times" | "new_key";
};

export const NEXT_STEP: Record<OrderProblem["code"], NextStep> = {
  invalid_input: { focus: "notice", ordered: "no" },
  pickup_too_soon: { focus: "time", ordered: "no", action: "times" },
  pickup_too_late: { focus: "time", ordered: "no", action: "times" },
  shop_closed: { focus: "time", ordered: "no", action: "times" },
  items_unavailable: { focus: "lines", ordered: "no" },
  total_changed: { focus: "notice", ordered: "no", action: "quote" },
  too_many_new_orders: { focus: "notice", ordered: "no" },
  idempotency_key_reused: {
    focus: "notice",
    ordered: "no",
    action: "new_key",
  },
  rate_limited: { focus: "notice", ordered: "as_before" },
  // An order sent earlier stays unresolved: its key must survive the reopening.
  telegram_login_failed: { focus: "notice", ordered: "as_before" },
  internal_error: { focus: "notice", ordered: "maybe" },
  no_answer: { focus: "notice", ordered: "maybe" },
};

/** `answer` is null when there was none, or it was not JSON. */
export function readAnswer(
  answer: { ok: boolean; body: unknown } | null,
): { ok: true; publicToken: string } | { ok: false; error: OrderProblem } {
  const body = answer?.body as
    | { publicToken?: unknown; error?: { code?: unknown } }
    | null
    | undefined;
  if (answer?.ok && typeof body?.publicToken === "string") {
    return { ok: true, publicToken: body.publicToken };
  }
  const code = body?.error?.code;
  if (answer?.ok || typeof code !== "string") {
    return { ok: false, error: { code: "no_answer" } };
  }
  return Object.hasOwn(NEXT_STEP, code)
    ? { ok: false, error: body?.error as OrderProblem }
    : { ok: false, error: { code: "internal_error" } };
}

/** The form fields that an `invalid_input` answer names, from top to bottom. */
export function wrongFields(error: OrderProblem): Field[] {
  return error.code === "invalid_input"
    ? FIELDS.filter((field) => error.fields.includes(field))
    : [];
}

/** Puts the problems the order ran into on the lines that are shown. */
export function withProblems(
  lines: QuotedLine[],
  found: { variantId: number; problem: LineProblem }[],
): QuotedLine[] {
  const problems = new Map(found.map((line) => [line.variantId, line.problem]));
  return lines.map((line): QuotedLine => {
    const problem = problems.get(line.variantId);
    if (!problem) return line;
    if (problem.code === "unavailable" || !("unitPrice" in line)) {
      const { variantId, quantity } = line;
      return { variantId, quantity, problem: { code: "unavailable" } };
    }
    return { ...line, problem };
  });
}

/* Delivery and payment */

/** What the courier costs; null is agreed by phone. */
export const deliveryLabel = (price: number | null): string =>
  price === null
    ? text.deliveryByPhone
    : price === 0
      ? text.deliveryFree
      : formatPrice(price);

/** "8600123412341234" becomes "8600 1234 1234 1234". */
export const groupCard = (number: string): string =>
  number.replace(/\D/g, "").replace(/(.{4})(?=.)/g, "$1 ");

/** What of an order can change while its page is open. */
export type Followed = {
  status: OrderStatus;
  payment: PaymentState;
  rejectReason: string | null;
  /** A date on the page, its text in the answer of the API. */
  payBefore: Date | string | null;
  telegram: boolean;
};

/** Two equal keys show the same page. */
export const followKey = (order: Followed): string =>
  JSON.stringify([
    order.status,
    order.payment,
    order.rejectReason,
    order.payBefore && new Date(order.payBefore).toISOString(),
    order.telegram,
  ]);

const SECOND = 1000;
const SLOWEST = 60 * SECOND;

/**
 * How long to wait before asking about the order again; null when nothing can
 * change any more. After each failure the pause doubles.
 */
export function followPause(
  { status, payment }: Pick<Followed, "status" | "payment">,
  failures: number,
): number | null {
  const over = status === "delivered" || status === "cancelled";
  if (over && payment !== "refund_due") return null;
  const paying =
    status === "new" &&
    (payment === "pending" || payment === "waiting_approval");
  return Math.min((paying ? 5 : 30) * SECOND * 2 ** failures, SLOWEST);
}

/* Days, as the shop's calendar has them. */

type Day = { date: string; weekday: number };

/** "Payshanba, 1-yanvar" */
export function fullDay({ date, weekday }: Day): string {
  const [, month, day] = date.split("-").map(Number);
  const name = messages.shop.weekdays[weekday] ?? "";
  return `${name.charAt(0).toUpperCase()}${name.slice(1)}, ${text.date(
    day ?? 0,
    messages.shop.months[(month ?? 0) - 1] ?? "",
  )}`;
}

/** `today` is the shop's date, which can differ from the browser's. */
export function dayLabel(day: Day, today: string): string {
  if (day.date === today) return text.today;
  const tomorrow = new Date(`${today}T00:00:00Z`);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  return day.date === tomorrow.toISOString().slice(0, 10)
    ? text.tomorrow
    : fullDay(day);
}
