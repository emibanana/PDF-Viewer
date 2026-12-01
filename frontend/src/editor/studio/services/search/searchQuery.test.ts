import { describe, expect, it } from "vitest";
import { compileQuery, type SearchOptions } from "./searchQuery";

const base: SearchOptions = { mode: "text", matchCase: false, wholeWord: false };

function run(query: string, text: string, options: Partial<SearchOptions> = {}) {
  const compiled = compileQuery(query, { ...base, ...options });
  if (!compiled.ok) return compiled.error;
  return compiled.match(text).map((range) => text.slice(range.start, range.end));
}

describe("compileQuery", () => {
  it("finds plain text ignoring case, and honours match case", () => {
    expect(run("beam", "Beam beam BEAM")).toEqual(["Beam", "beam", "BEAM"]);
    expect(run("beam", "Beam beam BEAM", { matchCase: true })).toEqual(["beam"]);
  });

  it("treats regex characters literally in text mode", () => {
    expect(run("a.c", "abc a.c")).toEqual(["a.c"]);
  });

  it("matches whole words only", () => {
    expect(run("cat", "cat concat cat.", { wholeWord: true })).toEqual(["cat", "cat"]);
  });

  it("expands * and ? in wildcard mode", () => {
    expect(run("wal?", "wall wale wa", { mode: "wildcard" })).toEqual(["wall", "wale"]);
    expect(run("A-1*", "A-101 A-2 A-1", { mode: "wildcard" })).toEqual(["A-101", "A-1"]);
  });

  it("runs a regex and reports a bad pattern", () => {
    expect(run("\\d{3}-\\d{4}", "call 555-0123 now", { mode: "regex" })).toEqual(["555-0123"]);
    expect(run("(", "x", { mode: "regex" })).toBe("invalid");
  });

  it("reports an empty query", () => {
    expect(run("   ", "x")).toBe("empty");
  });

  it("ANDs terms, so a page needs all of them", () => {
    expect(run("fire AND door", "fire rating of the door", { mode: "boolean" })).toEqual(["fire", "door"]);
    expect(run("fire AND door", "fire rating only", { mode: "boolean" })).toEqual([]);
  });

  it("ORs groups", () => {
    expect(run("fire OR smoke", "smoke only", { mode: "boolean" })).toEqual(["smoke"]);
  });

  it("excludes pages with a NOT term", () => {
    expect(run("door NOT steel", "a timber door", { mode: "boolean" })).toEqual(["door"]);
    expect(run("door NOT steel", "a steel door", { mode: "boolean" })).toEqual([]);
  });

  it("treats a quoted phrase as one term", () => {
    expect(run('"fire door" OR vent', "a fire door", { mode: "boolean" })).toEqual(["fire door"]);
    expect(run('"fire door"', "door fire", { mode: "boolean" })).toEqual([]);
  });

  it("rejects an unterminated quote and an all-NOT query", () => {
    expect(run('"fire', "fire", { mode: "boolean" })).toBe("invalid");
    expect(run("NOT door", "door", { mode: "boolean" })).toBe("invalid");
  });
});
