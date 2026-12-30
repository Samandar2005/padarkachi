import { z } from "zod";

/** The input is not usable; `fields` names the ones to correct. */
export type InvalidInput = { code: "invalid_input"; fields: string[] };

export function invalidInput(error: z.ZodError): InvalidInput {
  const fields = error.issues
    .map((issue) => issue.path[0])
    .filter((field) => typeof field === "string");
  return { code: "invalid_input", fields: [...new Set(fields)] };
}

/** The same for forms with lists: whole paths, for example `variants.0.price`. */
export function invalidPaths(error: z.ZodError): InvalidInput {
  const paths = error.issues.map((issue) => issue.path.join("."));
  return { code: "invalid_input", fields: [...new Set(paths.filter(Boolean))] };
}

const MAX_ID = 2_147_483_647;

/** False for what PostgreSQL would refuse with an error, such as NaN. */
export const isId = (value: number) =>
  Number.isInteger(value) && value >= 1 && value <= MAX_ID;

/** An id from a URL, or null when the text is not one. */
export function parseId(text: string): number | null {
  const id = /^[1-9]\d{0,9}$/.test(text) ? Number(text) : 0;
  return isId(id) ? id : null;
}

/** An id inside a JSON body. */
export const rowId = z.int().min(1).max(MAX_ID);

/**
 * Drops control characters: they are never meant, and PostgreSQL refuses a NUL.
 * Line breaks and tabs stay.
 */
export function stripControls(value: string): string {
  return value
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "");
}

/** One line of text: every run of white space becomes a single space. */
export const singleLine = (min: number, max: number) =>
  z
    .string()
    .transform((value) => stripControls(value).replace(/\s+/g, " ").trim())
    .pipe(z.string().min(min).max(max));

/** Free text; missing and blank both become null. */
export const optionalText = (max: number) =>
  z
    .string()
    .nullish()
    .transform((value) => stripControls(value ?? "").trim() || null)
    .pipe(z.string().max(max).nullable());

/** A few short lines, such as an address: no gaps and no empty lines. */
export const fewLines = (min: number, max: number) =>
  z
    .string()
    .transform((value) =>
      stripControls(value)
        .replace(/[^\S\n]+/g, " ")
        .replace(/ ?\n[ \n]*/g, "\n")
        .trim(),
    )
    .pipe(z.string().min(min).max(max));

/** In degrees; missing means none. */
export const optionalLocation = z
  .object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) })
  .nullish()
  .transform((value) => value ?? null);

/** Whole so'm. */
export const MAX_PRICE = 1_000_000_000;

/**
 * Accepts the ways Uzbek numbers are written, for example `90 123-45-67`,
 * `8 (90) 123 45 67` or `+998901234567`, and returns `+998XXXXXXXXX`.
 */
export function normalizePhone(input: string): string | null {
  const compact = input.replace(/[\s().\-\u2010-\u2015\u2212]/g, "");
  const match = /^(?:\+998|00998|998|8)?([2-9]\d{8})$/.exec(compact);
  return match ? `+998${match[1]}` : null;
}

export const phone = z.string().transform((value, context) => {
  const normalized = normalizePhone(value);
  if (normalized) return normalized;
  context.addIssue({ code: "custom", message: "Not an Uzbek phone number" });
  return z.NEVER;
});
