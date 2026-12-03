import { describe, expect, it } from "vitest";
import { compileQuery } from "./searchQuery";
import { combinePatterns, SEARCH_PATTERNS, type PatternId } from "./searchPatterns";

const OPTIONS = { mode: "regex", matchCase: true, wholeWord: false } as const;

function found(ids: PatternId[], text: string): string[] {
  const compiled = compileQuery(combinePatterns(ids), OPTIONS);
  if (!compiled.ok) throw new Error(`pattern did not compile: ${compiled.error}`);
  return compiled.match(text).map((range) => text.slice(range.start, range.end));
}

describe("search patterns", () => {
  it("compiles every pattern, alone and all together", () => {
    for (const pattern of SEARCH_PATTERNS) expect(compileQuery(pattern.source, OPTIONS).ok).toBe(true);
    expect(compileQuery(combinePatterns(SEARCH_PATTERNS.map((pattern) => pattern.id)), OPTIONS).ok).toBe(true);
  });

  it("finds emails", () => {
    expect(found(["email"], "Write to jo.smith+x@mail.example.co.uk or a@b.io today")).toEqual([
      "jo.smith+x@mail.example.co.uk",
      "a@b.io",
    ]);
  });

  it("finds phone numbers in common written forms", () => {
    const text = "Call +44 20 7946 0958, (555) 123-4567 or 0412 345 678.";
    expect(found(["phone"], text)).toEqual(["+44 20 7946 0958", "(555) 123-4567", "0412 345 678"]);
  });

  it("finds card numbers with spaces or dashes", () => {
    expect(found(["creditCard"], "Card 4111 1111 1111 1111 and 5500-0000-0000-0004.")).toEqual([
      "4111 1111 1111 1111",
      "5500-0000-0000-0004",
    ]);
  });

  it("finds US social security numbers", () => {
    expect(found(["ssn"], "SSN 123-45-6789, not 1234-45-6789")).toEqual(["123-45-6789"]);
  });

  it("finds an IBAN", () => {
    expect(found(["iban"], "Pay GB82 WEST 1234 5698 7654 32 now")).toEqual(["GB82 WEST 1234 5698 7654 32"]);
  });

  it("finds dates, web addresses and IP addresses", () => {
    expect(found(["date"], "On 03/12/2026 and 2026-12-03.")).toEqual(["03/12/2026", "2026-12-03"]);
    expect(found(["url"], "See https://example.com/a?b=1 and www.example.org.")).toEqual([
      "https://example.com/a?b=1",
      "www.example.org.",
    ]);
    expect(found(["ipAddress"], "Host 192.168.0.12 up")).toEqual(["192.168.0.12"]);
  });

  it("combines patterns into one alternation and returns nothing for none", () => {
    expect(found(["email", "ssn"], "a@b.io 123-45-6789")).toEqual(["a@b.io", "123-45-6789"]);
    expect(combinePatterns([])).toBe("");
  });
});
