import { z } from "zod";

/** The input is not usable; `fields` names the top-level fields to correct. */
export type InvalidInput = { code: "invalid_input"; fields: string[] };

export function invalidInput(error: z.ZodError): InvalidInput {
  const fields = error.issues
    .map((issue) => issue.path[0])
    .filter((field) => typeof field === "string");
  return { code: "invalid_input", fields: [...new Set(fields)] };
}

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
