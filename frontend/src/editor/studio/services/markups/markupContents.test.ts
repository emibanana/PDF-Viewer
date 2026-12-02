import { afterEach, describe, expect, it } from "vitest";
import { PdfAnnotationSubtype } from "@embedpdf/models";
import { computeMarkupPatch, normalizeMarkupAnnotation } from "./markupContents";
import { rememberDimensionExtras, resetDimensionExtrasForTests } from "./dimensionExtras";
import type { PageScale } from "./pageScaleStore";

const scale: PageScale = {
  scale: { factor: (0.0254 / 72) * 100, ratio: 100, unit: "m" },
  precision: 2,
  source: "user",
};

const line = (extra: Record<string, unknown> = {}) => ({
  type: PdfAnnotationSubtype.LINE,
  custom: { markup: { v: 1, kind: "length" } },
  linePoints: { start: { x: 0, y: 0 }, end: { x: 72, y: 0 } },
  ...extra,
});

const unitSquare = [
  { x: 0, y: 0 },
  { x: 72, y: 0 },
  { x: 72, y: 72 },
  { x: 0, y: 72 },
];

/** `annotation` with the patch applied, the way the plugin sync writes it. */
const applied = <A extends object>(annotation: A, patch: object | null): A => ({ ...annotation, ...patch });

describe("computeMarkupPatch", () => {
  it("writes the formatted value into the contents", () => {
    expect(computeMarkupPatch(line(), scale)?.contents).toBe("2.54 m");
  });

  it("uses the page precision", () => {
    expect(computeMarkupPatch(line(), { ...scale, precision: 0 })?.contents).toBe("3 m");
  });

  it("reports paper units while the page has no scale", () => {
    expect(computeMarkupPatch(line(), null)?.contents).toBe("25.40 mm");
  });

  it("changes nothing once the patch has been written", () => {
    const done = applied(line(), computeMarkupPatch(line(), scale));
    expect(computeMarkupPatch(done, scale)).toBeNull();
  });

  it("leaves a comment the user wrote alone", () => {
    const manual = line({ custom: { markup: { v: 1, kind: "length", manualContents: true } }, contents: "see detail 4" });
    const patch = computeMarkupPatch(manual, scale);
    expect(patch?.contents).toBeUndefined();
    expect(applied(manual, patch).contents).toBe("see detail 4");
  });

  it("rewrites a foreign measurement contents only when asked", () => {
    const foreign = {
      type: PdfAnnotationSubtype.LINE,
      intent: "LineDimension",
      contents: "10.58 m",
      linePoints: { start: { x: 0, y: 0 }, end: { x: 72, y: 0 } },
    };
    expect(computeMarkupPatch(foreign, scale)).toBeNull();
    expect(computeMarkupPatch(foreign, scale, { rewriteForeignContents: true })?.contents).toBe("2.54 m");
  });

  it("keeps a foreign measurement that is not a Length as it was, apart from its contents", () => {
    const area = {
      type: PdfAnnotationSubtype.POLYGON,
      intent: "PolygonDimension",
      contents: "0 sq m",
      vertices: unitSquare,
    };
    const patch = computeMarkupPatch(area, scale, { rewriteForeignContents: true });
    expect(patch?.custom).toBeUndefined();
    expect(patch?.rect).toBeUndefined();
  });

  it("never rewrites an annotation that is not a measurement", () => {
    const highlight = { type: PdfAnnotationSubtype.HIGHLIGHT, contents: "x" };
    expect(computeMarkupPatch(highlight, scale, { rewriteForeignContents: true })).toBeNull();
  });

  it("leaves annotations that are not ours alone", () => {
    const foreign = { type: PdfAnnotationSubtype.LINE, intent: "LineDimension", contents: "x" };
    expect(computeMarkupPatch(foreign, scale)).toBeNull();
  });

  it("defaults a wall height once the page has a scale, not before", () => {
    const wall = {
      type: PdfAnnotationSubtype.POLYLINE,
      custom: { markup: { v: 1, kind: "wall" } },
      vertices: [
        { x: 0, y: 0 },
        { x: 72, y: 0 },
      ],
    };
    expect(computeMarkupPatch(wall, null)).toEqual({ contents: "25.40 mm" });
    const patch = computeMarkupPatch(wall, scale);
    expect(patch?.custom).toEqual({ markup: { v: 1, kind: "wall", height: 3 } });
    expect(patch?.contents).toBe("7.62 sq m");
  });

  it("defaults a volume depth", () => {
    const slab = {
      type: PdfAnnotationSubtype.POLYGON,
      custom: { markup: { v: 1, kind: "volume" } },
      vertices: unitSquare,
    };
    expect(computeMarkupPatch(slab, scale)?.custom).toEqual({ markup: { v: 1, kind: "volume", depth: 0.1 } });
  });
});

describe("the patch of a Length", () => {
  afterEach(resetDimensionExtrasForTests);

  it("keeps the value the saved appearance shows, even when the comment is the user own", () => {
    const manual = line({ custom: { markup: { v: 1, kind: "length", manualContents: true } }, contents: "see detail 4" });
    expect(computeMarkupPatch(manual, scale)?.custom).toEqual({
      markup: { v: 1, kind: "length", manualContents: true, measured: "2.54 m" },
    });
  });

  it("fits the rect around the leaders, arrowheads and caption", () => {
    const rect = computeMarkupPatch(line({ rect: { origin: { x: 0, y: 0 }, size: { width: 72, height: 1 } } }), scale)?.rect;
    expect(rect).toBeDefined();
    expect(rect!.origin.x).toBeLessThan(0);
    expect(rect!.origin.x + rect!.size.width).toBeGreaterThan(72);
    expect(rect!.size.height).toBeGreaterThan(12);
  });

  it("grows the rect with the offset", () => {
    const near = computeMarkupPatch(line(), scale)!.rect!;
    const far = computeMarkupPatch(line({ custom: { markup: { v: 1, kind: "length", leader: 40 } } }), scale)!.rect!;
    expect(far.size.height).toBeGreaterThan(near.size.height + 20);
  });

  it("leaves the rect of a plain Line alone", () => {
    const plain = { ...line(), custom: { markup: { v: 1, kind: "line" } } };
    expect(computeMarkupPatch(plain, scale)?.rect).toBeUndefined();
  });

  it("makes an edited foreign Length one of ours, with the style it came with", () => {
    rememberDimensionExtras([["rev-1", { leader: 14, extension: 3, caption: "top" }]]);
    const foreign = {
      id: "rev-1",
      type: PdfAnnotationSubtype.LINE,
      intent: "LineDimension",
      contents: "10.58 m",
      linePoints: { start: { x: 0, y: 0 }, end: { x: 72, y: 0 } },
    };
    const patch = computeMarkupPatch(foreign, scale, { rewriteForeignContents: true });
    expect(patch?.custom).toEqual({
      markup: { v: 1, kind: "length", leader: 14, extension: 3, caption: "top", measured: "2.54 m" },
    });
    expect(patch?.rect).toBeDefined();
    expect(computeMarkupPatch(foreign, scale)).toBeNull();
  });
});

describe("normalizeMarkupAnnotation", () => {
  it("returns the same object when nothing needs writing", () => {
    const done = normalizeMarkupAnnotation(line(), scale);
    expect(done).not.toBe(line());
    expect(normalizeMarkupAnnotation(done, scale)).toBe(done);
  });
});
