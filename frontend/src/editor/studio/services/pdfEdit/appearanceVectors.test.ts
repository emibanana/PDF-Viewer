import { describe, expect, it } from "vitest";
import { IDENTITY, multiply, parseAppearanceVectors, type VectorPath, type VectorText } from "./appearanceVectors";

/** The appearance of a callout from a takeoff sheet: a white box, a leader with an arrowhead, three rotated lines of text. */
const CALLOUT = [
  "1 1 1 rg 0 0.75 0 RG 1.2 w 330.00 60.00 m 330.00 200.60 l 364.10 200.60 l 364.10 60.00 l h B",
  "0 0.75 0 RG 1.2 w 256.00 346.00 m 330.00 197.60 l S",
  "0 0.75 0 rg 256.00 346.00 m 261.99 341.16 l 256.26 338.31 l f",
  "BT /Helv 7.5 Tf 0 g 0.0000 1.0000 -1.0000 -0.0000 340.20 63.00 Tm (N22 UNDER SLAB \\(driveway\\) - dashed) Tj ET",
  "BT /Helv 7.5 Tf 0 g 0.0000 1.0000 -1.0000 -0.0000 349.90 63.00 Tm (REMOVE 150 \\(red\\) + NEW 225 \\(green\\)) Tj ET",
].join(" ");

const paths = (items: ReturnType<typeof parseAppearanceVectors>) => items.filter((item): item is VectorPath => item.kind === "path");
const texts = (items: ReturnType<typeof parseAppearanceVectors>) => items.filter((item): item is VectorText => item.kind === "text");

describe("parseAppearanceVectors", () => {
  const items = parseAppearanceVectors(CALLOUT);

  it("reads the box, the leader and the arrowhead with their colours", () => {
    const [box, leader, arrow] = paths(items);
    expect(box).toMatchObject({ fill: "#ffffff", stroke: "#00bf00", width: 1.2 });
    expect(box.d).toBe("M 330 60 L 330 200.6 L 364.1 200.6 L 364.1 60 Z");
    expect(leader).toMatchObject({ fill: null, stroke: "#00bf00", d: "M 256 346 L 330 197.6" });
    expect(arrow).toMatchObject({ fill: "#00bf00", stroke: null });
  });

  it("reads each line of text with its string, size, font and matrix", () => {
    const runs = texts(items);
    expect(runs.map((run) => run.text)).toEqual(["N22 UNDER SLAB (driveway) - dashed", "REMOVE 150 (red) + NEW 225 (green)"]);
    expect(runs[0]).toMatchObject({ size: 7.5, font: "Helv", fill: "#000000" });
    expect(runs[0].matrix.map((value) => Math.abs(value) < 1e-9 ? 0 : value)).toEqual([0, 1, -1, 0, 340.2, 63]);
  });

  it("starts from the matrix it is given", () => {
    const flip = multiply([1, 0, 0, -1, -253, 349], IDENTITY);
    const [box] = paths(parseAppearanceVectors(CALLOUT, flip));
    expect(box.d).toBe("M 77 289 L 77 148.4 L 111.1 148.4 L 111.1 289 Z");
  });
});

describe("parseAppearanceVectors operators", () => {
  it("applies cm and restores it with Q", () => {
    const [moved, back] = paths(parseAppearanceVectors("q 1 0 0 1 10 20 cm 0 0 5 5 re f Q 0 0 5 5 re f"));
    expect(moved.d).toBe("M 10 20 L 15 20 L 15 25 L 10 25 Z");
    expect(back.d).toBe("M 0 0 L 5 0 L 5 5 L 0 5 Z");
  });

  it("closes and paints with s and b, and draws curves", () => {
    const [shut, filled] = paths(parseAppearanceVectors("0 0 m 4 0 l 4 4 l s 1 0 0 rg 0 0 m 1 1 2 2 3 0 c b"));
    expect(shut.d.endsWith("Z")).toBe(true);
    expect(shut.fill).toBeNull();
    expect(filled.d).toBe("M 0 0 C 1 1 2 2 3 0 Z");
    expect(filled.fill).toBe("#ff0000");
    expect(filled.stroke).toBe("#000000");
  });

  it("reads colours of one, three and four components", () => {
    const [a, b, c] = paths(parseAppearanceVectors("0.5 g 0 0 1 1 re f 0 0 1 rg 0 0 1 1 re f 0 0 0 1 k 0 0 1 1 re f"));
    expect([a.fill, b.fill, c.fill]).toEqual(["#808080", "#0000ff", "#000000"]);
  });

  it("reads TJ arrays, hex strings and Td moves, and skips invisible text", () => {
    const runs = texts(parseAppearanceVectors("BT /F1 10 Tf 5 7 Td [(Wa) -300 (ter)] TJ 0 -12 Td <4869> Tj 3 Tr (hidden) Tj ET"));
    expect(runs.map((run) => run.text)).toEqual(["Wa ter", "Hi"]);
    expect(runs[0].matrix.slice(4)).toEqual([5, 7]);
    expect(runs[1].matrix.slice(4)).toEqual([5, -5]);
  });

  it("ignores what it cannot draw and keeps going", () => {
    const items = parseAppearanceVectors("/GS gs /Im1 Do 0 0 10 10 re W n 0 0 10 10 re S % a comment\n1 0 0 1 0 0 cm");
    expect(paths(items)).toHaveLength(1);
  });

  it("reads escapes in literal strings", () => {
    const [run] = texts(parseAppearanceVectors("BT /F1 8 Tf (a\\\\b\\(c\\)\\101\\n) Tj ET"));
    expect(run.text).toBe("a\\b(c)A\n");
  });
});
