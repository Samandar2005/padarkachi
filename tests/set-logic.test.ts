import { describe, expect, it } from "vitest";
import {
  boxPositions,
  MAX_SET_ITEMS,
  nextHint,
  setTotal,
} from "@/components/home/set-logic";

describe("boxPositions", () => {
  it.each([
    [[], []],
    [["gullar"], [50]],
    [["atirlar"], [50]],
    [["atirlar", "kosmetika"], [34, 66]],
    [["atirlar", "kosmetika", "shirinlik"], [20, 50, 80]],
    [["gullar", "gullar"], [26, 74]],
    [["atirlar", "gullar"], [72, 33]],
    [["gullar", "atirlar", "kosmetika"], [33, 55, 83]],
    [["gullar", "atirlar", "gullar"], [26, 72, 68]],
  ])("%j", (categories, expected) => {
    expect(boxPositions(categories)).toEqual(expected);
  });

  it("keeps every item of a full box over the box", () => {
    for (let tall = 0; tall <= MAX_SET_ITEMS; tall++) {
      const categories = Array.from({ length: MAX_SET_ITEMS }, (_, index) =>
        index < tall ? "gullar" : "atirlar",
      );
      const positions = boxPositions(categories);
      expect(positions).toHaveLength(MAX_SET_ITEMS);
      expect(Math.min(...positions)).toBeGreaterThanOrEqual(20);
      expect(Math.max(...positions)).toBeLessThanOrEqual(83);
    }
  });
});

describe("setTotal", () => {
  it("adds the gift box only when something is in it", () => {
    expect(setTotal([], 45_000)).toBe(0);
    expect(setTotal([180_000, 95_000], 45_000)).toBe(320_000);
  });

  it("works without a gift box", () => {
    expect(setTotal([180_000, 95_000])).toBe(275_000);
  });
});

describe("nextHint", () => {
  const available = ["gullar", "atirlar", "kosmetika"];
  const hint = (inBox: string[], rest = {}) =>
    nextHint({ saved: false, inBox, available, greeting: "", ...rest });

  it("leads through the categories to the greeting", () => {
    expect(hint([])).toBe("startWithFlowers");
    expect(hint(["atirlar"])).toBe("addFlowers");
    expect(hint(["gullar"])).toBe("addPerfume");
    expect(hint(["gullar", "atirlar"])).toBe("addCosmetics");
    expect(hint(available)).toBe("writeGreeting");
    expect(hint(available, { greeting: "  " })).toBe("writeGreeting");
    expect(hint(available, { greeting: "Rahmat" })).toBe("ready");
  });

  it("offers chocolate after flowers, and nothing for other new kinds", () => {
    const all = [...available, "shokoladlar", "texnika", "kichik-sovgalar"];
    const next = (inBox: string[]) => hint(inBox, { available: all });
    expect(next(["gullar"])).toBe("addChocolate");
    expect(next(["gullar", "shokoladlar"])).toBe("addPerfume");
    expect(next([...available, "shokoladlar"])).toBe("writeGreeting");
  });

  it("never offers a category that is not there", () => {
    expect(hint([], { available: ["shirinlik"] })).toBe("start");
    expect(hint(["shirinlik"], { available: ["shirinlik"] })).toBe(
      "writeGreeting",
    );
  });

  it("says when the box is full or already in the cart", () => {
    const full = Array.from({ length: MAX_SET_ITEMS }, () => "gullar");
    expect(hint(full)).toBe("full");
    expect(hint(full, { saved: true })).toBe("saved");
  });
});
