/**
 * Catalog text is typed with a plain apostrophe. On screen o‘ and g‘ get a
 * turned one (U+2018), every other place the usual one (U+2019).
 */
export function typo(text: string): string {
  return text.replace(/([oOgG])['`ʻ]/g, "$1‘").replace(/['`]/g, "’");
}
