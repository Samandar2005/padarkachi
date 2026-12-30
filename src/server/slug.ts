import { eq, like, or } from "drizzle-orm";
import type { Db } from "@/db/client";
import { categories, products } from "@/db/schema";
import { APOSTROPHES } from "./search";

const FALLBACK = "mahsulot";
const MAX_LENGTH = 80;

/** Uzbek Cyrillic, with the Russian letters that names borrow. */
const CYRILLIC: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "yo", ж: "j", з: "z",
  и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r",
  с: "s", т: "t", у: "u", ф: "f", х: "x", ц: "ts", ч: "ch", ш: "sh", щ: "sh",
  ъ: "", ы: "i", ь: "", э: "e", ю: "yu", я: "ya", ў: "o", қ: "q", ғ: "g",
  ҳ: "h",
};

/** "Qo‘l kremi" becomes "qol-kremi". */
export function slugify(name: string): string {
  const slug = [...name.normalize("NFC").toLowerCase()]
    .filter((letter) => !APOSTROPHES.includes(letter))
    .map((letter) => CYRILLIC[letter] ?? letter)
    .join("")
    // Splits é into e and an accent, which is then dropped, and № into No.
    .normalize("NFKD")
    .toLowerCase()
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, MAX_LENGTH)
    .replace(/^-+|-+$/g, "");
  return slug || FALLBACK;
}

/**
 * Inserts a row under the first free slug: `atir`, `atir-2`, `atir-3`...
 * `insert` must do nothing on a slug conflict and return the new id. A parallel
 * insert of the same slug makes it wait and then try the next one, so this
 * needs no lock.
 */
export async function insertWithSlug(
  db: Db,
  table: typeof products | typeof categories,
  name: string,
  insert: (slug: string) => Promise<{ id: number }[]>,
): Promise<number> {
  const base = slugify(name);
  const rows = await db
    .select({ slug: table.slug })
    .from(table)
    .where(or(eq(table.slug, base), like(table.slug, `${base}-%`)));
  const taken = new Set(rows.map((row) => row.slug));
  for (let number = 1; ; number++) {
    const slug = number === 1 ? base : `${base}-${number}`;
    if (taken.has(slug)) continue;
    const [created] = await insert(slug);
    if (created) return created.id;
  }
}
