import { sql, type SQL } from "drizzle-orm";
import { stripControls } from "./input";

// Shared by the lists of the shop and of the admin panel.

const MAX_PAGE = 10_000;
const MAX_SEARCH_LENGTH = 100;

/** Characters people type for the apostrophe in o' and g'. */
export const APOSTROPHES = "'’‘ʻʼ`´′";

export function clampInteger(
  value: number | undefined,
  fallback: number,
  max: number,
): number {
  if (value === undefined || !Number.isFinite(value)) return fallback;
  return Math.min(Math.max(Math.trunc(value), 1), max);
}

export const pageNumber = (value: number | undefined) =>
  clampInteger(value, 1, MAX_PAGE);

/** Case and apostrophes do not matter, so "bo’yoq", "Bo'yoq" and "boyoq" match. */
const searchable = (text: SQL) =>
  sql`lower(translate(${text}, ${APOSTROPHES}, ''))`;

export const searchWords = (search: string) =>
  stripControls(search).slice(0, MAX_SEARCH_LENGTH).split(/\s+/).filter(Boolean);

/** For `like`: finds the text anywhere, with `%` and `_` taken literally. */
export const anywhere = (text: string) =>
  `%${text.replace(/[\\%_]/g, "\\$&")}%`;

/** One condition per word; every word must occur somewhere in the text. */
export function containsWords(text: SQL, search: string): SQL[] {
  return searchWords(search).map(
    (word) =>
      sql`${searchable(text)} like ${searchable(sql`${anywhere(word)}::text`)}`,
  );
}
