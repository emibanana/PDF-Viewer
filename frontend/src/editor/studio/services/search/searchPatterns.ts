/**
 * Ready-made patterns for finding personal and financial data. Each is a regex source for the
 * search panel's `regex` mode, so a chosen pattern stays editable in the query box. They aim at
 * the common written forms and favour finding too much over missing a number: every hit is
 * reviewed in the results before it is redacted.
 */
export type PatternId = "email" | "phone" | "creditCard" | "ssn" | "iban" | "date" | "url" | "ipAddress";

export interface SearchPattern {
  id: PatternId;
  label: string;
  source: string;
}

export const SEARCH_PATTERNS: readonly SearchPattern[] = [
  { id: "email", label: "Email addresses", source: "[\\w.+-]+@[\\w-]+(?:\\.[\\w-]+)+" },
  // Optional country code, then 9 to 11 digits in groups split by a space, dot, dash or brackets.
  { id: "phone", label: "Phone numbers", source: "(?<![\\w])\\+?\\(?\\d{1,4}\\)?(?:[ .-]?\\(?\\d{2,4}\\)?){2,4}(?![\\w])" },
  { id: "creditCard", label: "Card numbers", source: "(?<!\\d)(?:\\d[ -]?){12,18}\\d(?!\\d)" },
  { id: "ssn", label: "US Social Security numbers", source: "(?<!\\d)\\d{3}-\\d{2}-\\d{4}(?!\\d)" },
  { id: "iban", label: "IBAN", source: "\\b[A-Z]{2}\\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,3})?\\b" },
  {
    id: "date",
    label: "Dates",
    source: "\\b(?:\\d{1,2}[/.-]\\d{1,2}[/.-]\\d{2,4}|\\d{4}-\\d{2}-\\d{2})\\b",
  },
  { id: "url", label: "Web addresses", source: "\\bhttps?://[^\\s<>\"]+|\\bwww\\.[^\\s<>\"]+" },
  { id: "ipAddress", label: "IP addresses", source: "\\b(?:\\d{1,3}\\.){3}\\d{1,3}\\b" },
];

/** One regex source that matches any of the chosen patterns; empty when none are chosen. */
export function combinePatterns(ids: readonly PatternId[]): string {
  const sources = SEARCH_PATTERNS.filter((pattern) => ids.includes(pattern.id)).map((pattern) => pattern.source);
  return sources.length === 1 ? sources[0] : sources.map((source) => `(?:${source})`).join("|");
}

