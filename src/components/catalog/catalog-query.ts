// The catalog's state lives in its address, so a link can be shared.
import type { ProductQuery } from "@/server/catalog";

export const PRICE_LIMITS = [100_000, 200_000, 350_000, 500_000, 1_000_000];

export const MAX_SEARCH_LENGTH = 100;

/** Far above any price here; anything larger is a typing mistake. */
const MAX_PRICE = 2_147_483_647;
/** The server's own ceiling. */
const MAX_PAGE = 10_000;

export type CatalogQuery = {
  category?: string;
  maxPrice?: number;
  search?: string;
  sort?: "arzon" | "qimmat";
  page: number;
};

export type CatalogParams = Record<string, string | string[] | undefined>;

export type CatalogHref = "/katalog" | `/katalog?${string}`;

function positiveInteger(text: string): number | undefined {
  const value = /^\d+$/.test(text) ? Number(text) : 0;
  return value >= 1 ? value : undefined;
}

/** Broken values are dropped; a repeated parameter counts once. */
export function parseCatalogQuery(params: CatalogParams): CatalogQuery {
  const first = (name: string) => {
    const value = params[name];
    return ((Array.isArray(value) ? value[0] : value) ?? "")
      .replaceAll("\0", "")
      .trim();
  };

  const category = first("turi");
  const maxPrice = positiveInteger(first("narx"));
  const search = first("q").slice(0, MAX_SEARCH_LENGTH).trim();
  const sort = first("saralash");
  const page = positiveInteger(first("sahifa")) ?? 1;

  return {
    category: /^[a-z0-9-]+$/.test(category) ? category : undefined,
    maxPrice:
      maxPrice !== undefined && maxPrice <= MAX_PRICE ? maxPrice : undefined,
    search: search || undefined,
    sort: sort === "arzon" || sort === "qimmat" ? sort : undefined,
    page: Math.min(page, MAX_PAGE),
  };
}

export function catalogHref({
  category,
  maxPrice,
  search,
  sort,
  page,
}: CatalogQuery): CatalogHref {
  const params = new URLSearchParams();
  if (category) params.set("turi", category);
  if (search) params.set("q", search);
  if (maxPrice !== undefined) params.set("narx", String(maxPrice));
  if (sort) params.set("saralash", sort);
  if (page > 1) params.set("sahifa", String(page));
  const query = params.toString();
  return query ? `/katalog?${query}` : "/katalog";
}

export function toProductQuery({
  category,
  maxPrice,
  search,
  sort,
  page,
}: CatalogQuery): ProductQuery {
  return {
    categorySlug: category,
    maxPrice,
    search,
    sort: sort && ({ arzon: "price_asc", qimmat: "price_desc" } as const)[sort],
    page,
  };
}

/** The offered limits, plus the one from the address when it is another. */
export function priceOptions(current: number | undefined): number[] {
  if (current === undefined || PRICE_LIMITS.includes(current)) {
    return PRICE_LIMITS;
  }
  return [...PRICE_LIMITS, current].sort((a, b) => a - b);
}
