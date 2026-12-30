import { describe, expect, it } from "vitest";
import {
  attemptFor,
  dayLabel,
  deliveryLabel,
  followKey,
  followPause,
  fullDay,
  groupCard,
  NEXT_STEP,
  parseAttempt,
  parseDraft,
  readAnswer,
  readForm,
  readName,
  readPhone,
  withProblems,
  wrongFields,
  type Followed,
  type FormInput,
  type OrderContent,
} from "@/components/order/order-logic";
import { normalizePhone } from "@/server/input";

const form: FormInput = {
  name: " Aziza  Karimova ",
  phone: "90 000 00 01",
  deliveryAddress: " Bobur ko‘chasi 5\nMaktab yonida ",
  pickupAt: "2026-06-15T09:00:00.000Z",
  cardText: " Tabriklayman! ",
  note: "",
};

const content: OrderContent = {
  name: "Aziza Karimova",
  phone: "+998900000001",
  deliveryAddress: "Bobur ko‘chasi 5\nMaktab yonida",
  pickupAt: "2026-06-15T09:00:00.000Z",
  cardText: "Tabriklayman!",
  note: "",
  items: [
    { variantId: 7, quantity: 1 },
    { variantId: 2, quantity: 3 },
  ],
  total: 500_000,
  location: null,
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
        deliveryAddress: "Bobur ko‘chasi 5\nMaktab yonida",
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
        deliveryAddress: " uy ",
        pickupAt: "",
        cardText: "a".repeat(301),
        note: "a".repeat(501),
      }),
    ).toEqual({
      ok: false,
      fields: [
        "name",
        "phone",
        "deliveryAddress",
        "pickupAt",
        "cardText",
        "note",
      ],
    });
  });

  it("takes an address of 5 to 300 characters", () => {
    const read = (deliveryAddress: string) =>
      readForm({ ...form, deliveryAddress }).ok;
    expect(read("Uy 12")).toBe(true);
    expect(read("a".repeat(300))).toBe(true);
    expect(read(" Uy 1 ")).toBe(false);
    expect(read("A  \n\n\n 1")).toBe(false);
    expect(read("a".repeat(301))).toBe(false);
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
    { deliveryAddress: "Bobur ko‘chasi 6" },
    { pickupAt: "2026-06-15T09:30:00.000Z" },
    { cardText: "" },
    { note: "Lenta qizil bo‘lsin" },
    { total: 500_001 },
    { location: { lat: 41.311081, lng: 69.240562 } },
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

  it("reads an attempt saved without a location as one with none", () => {
    const old: Partial<OrderContent> = { ...content };
    delete old.location;
    const restored = parseAttempt(JSON.stringify({ ...first, content: old }));
    expect(attemptFor(content, restored, () => "key-2").key).toBe("key-1");
  });

  it.each([null, "", "{", "null", "[]", '{"key":"a","uncertain":true}'])(
    "ignores the broken record %j",
    (json) => {
      expect(parseAttempt(json)).toBeNull();
    },
  );

  it("reads a broken draft as empty fields", () => {
    const empty = {
      name: "",
      phone: "",
      deliveryAddress: "",
      pickupAt: "",
      note: "",
      location: null,
    };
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

describe("delivery and payment", () => {
  it("says what the delivery costs", () => {
    expect(deliveryLabel(null)).toBe("telefonda kelishiladi");
    expect(deliveryLabel(0)).toBe("Bepul");
    expect(deliveryLabel(25_000)).toBe("25\u00a0000\u00a0so‘m");
  });

  it("groups the card number by four", () => {
    expect(groupCard("8600123412341234")).toBe("8600 1234 1234 1234");
    expect(groupCard("8600 1234 1234 1234")).toBe("8600 1234 1234 1234");
  });

  const order: Followed = {
    status: "new",
    payment: "pending",
    rejectReason: null,
    payBefore: new Date("2026-06-15T09:00:00.000Z"),
    telegram: false,
  };

  it("sees the page and the answer of the API as the same order", () => {
    const answer = JSON.parse(JSON.stringify(order)) as Followed;
    expect(followKey(answer)).toBe(followKey(order));
  });

  it.each([
    { status: "confirmed" },
    { payment: "waiting_approval" },
    { rejectReason: "Pul tushmagan" },
    { payBefore: "2026-06-15T10:00:00.000Z" },
    { payBefore: null },
    { telegram: true },
  ] satisfies Partial<Followed>[])("notices %j", (change) => {
    expect(followKey({ ...order, ...change })).not.toBe(followKey(order));
  });

  it("asks often while the payment can change, then slowly, then never", () => {
    const pause = (
      status: Followed["status"],
      payment: Followed["payment"],
      failures = 0,
    ) => followPause({ status, payment }, failures);
    expect(pause("new", "pending")).toBe(5_000);
    expect(pause("new", "waiting_approval")).toBe(5_000);
    expect(pause("confirmed", "paid")).toBe(30_000);
    expect(pause("cancelled", "refund_due")).toBe(30_000);
    expect(pause("cancelled", "pending")).toBeNull();
    expect(pause("delivered", "paid")).toBeNull();
    expect(pause("new", "pending", 2)).toBe(20_000);
    expect(pause("new", "pending", 50)).toBe(60_000);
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
