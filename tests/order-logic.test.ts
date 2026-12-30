import { describe, expect, it } from "vitest";
import {
  attemptFor,
  dayLabel,
  fullDay,
  NEXT_STEP,
  parseAttempt,
  parseDraft,
  readAnswer,
  readForm,
  readName,
  readPhone,
  withProblems,
  wrongFields,
  type FormInput,
  type OrderContent,
} from "@/components/order/order-logic";
import { normalizePhone } from "@/server/input";

const form: FormInput = {
  name: " Aziza  Karimova ",
  phone: "90 000 00 01",
  pickupAt: "2026-06-15T09:00:00.000Z",
  cardText: " Tabriklayman! ",
  note: "",
};

const content: OrderContent = {
  name: "Aziza Karimova",
  phone: "+998900000001",
  pickupAt: "2026-06-15T09:00:00.000Z",
  cardText: "Tabriklayman!",
  note: "",
  items: [
    { variantId: 7, quantity: 1 },
    { variantId: 2, quantity: 3 },
  ],
  total: 500_000,
};

describe("reading the form", () => {
  it.each([
    "+998901234567",
    "998901234567",
    "00998901234567",
    "901234567",
    "8901234567",
    " 90 123-45-67 ",
    "+998 (90) 123.45.67",
    "881234567",
    "",
    "12345",
    "+901234567",
    "+79161234567",
    "90123456a",
    "+998 001 23 45 67",
  ])("reads the phone %j exactly like the server", (input) => {
    expect(readPhone(input)).toBe(normalizePhone(input));
  });

  it("takes a name of 2 to 60 characters", () => {
    expect(readName("  Al\ti ")).toBe("Al i");
    expect(readName(" A ")).toBeNull();
    expect(readName("a".repeat(61))).toBeNull();
  });

  it("returns clean values", () => {
    expect(readForm(form)).toEqual({
      ok: true,
      value: {
        name: "Aziza Karimova",
        phone: "+998900000001",
        pickupAt: form.pickupAt,
        cardText: "Tabriklayman!",
        note: "",
      },
    });
  });

  it("names the wrong fields from top to bottom", () => {
    expect(
      readForm({
        name: "",
        phone: "1",
        pickupAt: "",
        cardText: "a".repeat(301),
        note: "a".repeat(501),
      }),
    ).toEqual({
      ok: false,
      fields: ["name", "phone", "pickupAt", "cardText", "note"],
    });
  });
});

describe("the submit key", () => {
  const first = attemptFor(content, null, () => "key-1");

  it("stays for the same content, whatever the order of the lines", () => {
    const again = { ...content, items: [...content.items].reverse() };
    expect(attemptFor(again, first, () => "key-2")).toBe(first);
  });

  it.each([
    { name: "Boshqa" },
    { phone: "+998900000002" },
    { pickupAt: "2026-06-15T09:30:00.000Z" },
    { cardText: "" },
    { note: "Lenta qizil bo‘lsin" },
    { total: 500_001 },
    { items: [{ variantId: 7, quantity: 1 }] },
  ])("changes with %j", (change) => {
    expect(
      attemptFor({ ...content, ...change }, first, () => "key-2").key,
    ).toBe("key-2");
  });

  it("survives a reload together with its content", () => {
    const sent = { ...first, uncertain: true };
    const restored = parseAttempt(JSON.stringify(sent));
    expect(restored).toEqual(sent);
    expect(attemptFor(content, restored, () => "key-2").key).toBe("key-1");
  });

  it.each([null, "", "{", "null", "[]", '{"key":"a","uncertain":true}'])(
    "ignores the broken record %j",
    (json) => {
      expect(parseAttempt(json)).toBeNull();
    },
  );

  it("reads a broken draft as empty fields", () => {
    const empty = { name: "", phone: "", pickupAt: "", note: "" };
    expect(parseDraft("nonsense")).toEqual(empty);
    expect(parseDraft('{"name":"Ali","phone":5}')).toEqual({
      ...empty,
      name: "Ali",
    });
  });
});

describe("the answer of the API", () => {
  it("returns the token of a created order", () => {
    expect(readAnswer({ ok: true, body: { publicToken: "t" } })).toEqual({
      ok: true,
      publicToken: "t",
    });
  });

  it("keeps the details of a known error", () => {
    const error = { code: "total_changed", total: 5 };
    expect(readAnswer({ ok: false, body: { error } })).toEqual({
      ok: false,
      error,
    });
  });

  it.each([
    [null, "no_answer"],
    [{ ok: true, body: {} }, "no_answer"],
    [{ ok: false, body: "Bad gateway" }, "no_answer"],
    [{ ok: false, body: { error: { code: "payload_too_large" } } }, "internal_error"],
    [{ ok: false, body: { error: { code: "toString" } } }, "internal_error"],
  ])("reads %j as %s", (answer, code) => {
    expect(readAnswer(answer)).toEqual({ ok: false, error: { code } });
  });

  it("treats an order as possible only when nobody can tell", () => {
    const codes = Object.entries(NEXT_STEP)
      .filter(([, step]) => step.ordered === "maybe")
      .map(([code]) => code);
    expect(codes).toEqual(["internal_error", "no_answer"]);
    expect(NEXT_STEP.rate_limited.ordered).toBe("as_before");
    expect(NEXT_STEP.telegram_login_failed).toEqual({
      focus: "notice",
      ordered: "as_before",
    });
  });

  it("finds the form fields that the answer names", () => {
    const fields = ["phone", "items", "name"];
    expect(wrongFields({ code: "invalid_input", fields })).toEqual([
      "name",
      "phone",
    ]);
    expect(wrongFields({ code: "shop_closed" })).toEqual([]);
  });

  it("puts the problems on their lines", () => {
    const line = (variantId: number) => ({
      variantId,
      quantity: 2,
      productSlug: "gul",
      productName: "Gul",
      variantLabel: "Katta",
      unitPrice: 10,
      lineTotal: 20,
      image: null,
      problem: null,
    });
    const short = { code: "insufficient_stock", available: 1 } as const;
    expect(
      withProblems(
        [line(1), line(2), line(3)],
        [
          { variantId: 2, problem: short },
          { variantId: 3, problem: { code: "unavailable" } },
        ],
      ),
    ).toEqual([
      line(1),
      { ...line(2), problem: short },
      { variantId: 3, quantity: 2, problem: { code: "unavailable" } },
    ]);
  });
});

describe("day labels", () => {
  it("names today and tomorrow, also over the end of a year", () => {
    const today = "2026-12-31";
    expect(dayLabel({ date: today, weekday: 3 }, today)).toBe("Bugun");
    expect(dayLabel({ date: "2027-01-01", weekday: 4 }, today)).toBe("Ertaga");
    expect(dayLabel({ date: "2027-01-02", weekday: 5 }, today)).toBe(
      "Shanba, 2-yanvar",
    );
  });

  it("writes the whole day", () => {
    expect(fullDay({ date: "2026-06-15", weekday: 0 })).toBe(
      "Dushanba, 15-iyun",
    );
  });
});
