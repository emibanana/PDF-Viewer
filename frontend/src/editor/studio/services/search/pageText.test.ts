import { describe, expect, it } from "vitest";
import { buildPageText, rectsForRange, snippetFor, type PdfTextItem } from "./pageText";

const PAGE_HEIGHT = 800;
const project = (x: number, y: number): [number, number] => [x, PAGE_HEIGHT - y];

const item = (str: string, e: number, f: number, width: number, hasEOL = false): PdfTextItem => ({
  str,
  transform: [10, 0, 0, 10, e, f],
  width,
  height: 10,
  hasEOL,
});

describe("buildPageText", () => {
  it("joins items and breaks lines at end-of-line items", () => {
    const page = buildPageText([item("Fire ", 0, 700, 25), item("door", 25, 700, 20, true), item("Wall", 0, 680, 20)], project);
    expect(page.text).toBe("Fire door\nWall");
  });
});

describe("rectsForRange", () => {
  it("maps a range inside one item by proportion of its width, flipping y", () => {
    const page = buildPageText([item("abcd", 100, 700, 40)], project);
    const [rect] = rectsForRange(page, { start: 1, end: 3 });
    expect(rect.x).toBeCloseTo(110);
    expect(rect.width).toBeCloseTo(20);
    expect(rect.y).toBeCloseTo(PAGE_HEIGHT - 700 - 8.5);
    expect(rect.height).toBeCloseTo(10.5);
  });

  it("returns one rectangle per item a range crosses", () => {
    const page = buildPageText([item("ab", 0, 700, 20), item("cd", 30, 700, 20)], project);
    expect(rectsForRange(page, { start: 1, end: 3 })).toHaveLength(2);
  });

  it("handles text running down the page", () => {
    const rotated: PdfTextItem = { str: "ab", transform: [0, 10, -10, 0, 50, 100], width: 20, height: 10 };
    const [rect] = rectsForRange(buildPageText([rotated], project), { start: 0, end: 2 });
    expect(rect.height).toBeCloseTo(20);
    expect(rect.width).toBeCloseTo(10.5);
  });
});

describe("snippetFor", () => {
  it("keeps context around the match and marks the cut ends", () => {
    const text = `${"x".repeat(50)} fire door ${"y".repeat(50)}`;
    const snippet = snippetFor(text, { start: 51, end: 60 });
    expect(snippet.match).toBe("fire door");
    expect(snippet.before.startsWith("…")).toBe(true);
    expect(snippet.after.endsWith("…")).toBe(true);
  });
});

describe("rectsForRange with a measurer", () => {
  it("places characters by measured width instead of an even split", () => {
    const widths: Record<string, number> = { i: 1, W: 9 };
    const measure = (_item: PdfTextItem, text: string) => [...text].reduce((sum, char) => sum + widths[char], 0);
    const page = buildPageText([item("iW", 0, 700, 100)], project, measure);
    const [rect] = rectsForRange(page, { start: 1, end: 2 });
    expect(rect.x).toBeCloseTo(10);
    expect(rect.width).toBeCloseTo(90);
  });
});
