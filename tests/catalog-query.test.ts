import { describe, expect, it } from "vitest";
import {
  catalogHref,
  parseCatalogQuery,
  priceOptions,
  PRICE_LIMITS,
  toProductQuery,
} from "@/components/catalog/catalog-query";

const nothing = {
  category: undefined,
  maxPrice: undefined,
  search: undefined,
  sort: undefined,
  page: 1,
};

describe("parseCatalogQuery", () => {
  it("reads every parameter", () => {
    expect(
      parseCatalogQuery({
        turi: "gullar",
        narx: "200000",
        q: "  atir  ",
        saralash: "arzon",
        sahifa: "3",
      }),
    ).toEqual({
      category: "gullar",
      maxPrice: 200_000,
      search: "atir",
      sort: "arzon",
      page: 3,
    });
  });

  it("ignores broken and unknown values", () => {
    expect(
      parseCatalogQuery({
        turi: "../x",
        narx: "-5",
        q: "   ",
        saralash: "newest",
        sahifa: "1.5",
        boshqa: "1",
      }),
    ).toEqual(nothing);
    expect(parseCatalogQuery({ narx: "0", sahifa: "0" })).toEqual(nothing);
    expect(parseCatalogQuery({ narx: "99999999999" })).toEqual(nothing);
  });

  it("counts a repeated parameter once", () => {
    expect(parseCatalogQuery({ narx: ["100", "200"], q: ["a", "b"] })).toEqual({
      ...nothing,
      maxPrice: 100,
      search: "a",
    });
  });

  it("caps the search and the page", () => {
    const query = parseCatalogQuery({
      q: "a".repeat(500),
      sahifa: "9".repeat(30),
    });
    expect(query.search).toHaveLength(100);
    expect(query.page).toBe(10_000);
  });
});

describe("catalogHref", () => {
  it("leaves out what is empty", () => {
    expect(catalogHref({ page: 1 })).toBe("/katalog");
    expect(catalogHref({ search: "", sort: "qimmat", page: 1 })).toBe(
      "/katalog?saralash=qimmat",
    );
  });

  it("round-trips through parseCatalogQuery", () => {
    const query = {
      category: "atirlar",
      maxPrice: 65_000,
      search: "gul & atir",
      sort: "qimmat" as const,
      page: 2,
    };
    const url = new URL(catalogHref(query), "http://localhost");
    expect(
      parseCatalogQuery(Object.fromEntries(url.searchParams)),
    ).toEqual(query);
  });
});

it("maps the sort to the server's names", () => {
  expect(toProductQuery({ sort: "arzon", page: 1 }).sort).toBe("price_asc");
  expect(toProductQuery({ sort: "qimmat", page: 1 }).sort).toBe("price_desc");
  expect(toProductQuery({ page: 1 }).sort).toBeUndefined();
});

it("offers the price from the address too", () => {
  expect(priceOptions(undefined)).toEqual(PRICE_LIMITS);
  expect(priceOptions(200_000)).toEqual(PRICE_LIMITS);
  expect(priceOptions(50_000)).toEqual([50_000, ...PRICE_LIMITS]);
});
