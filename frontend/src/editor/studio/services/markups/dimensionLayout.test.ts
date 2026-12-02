import { afterEach, describe, expect, it } from "vitest";
import { PdfAnnotationSubtype } from "@embedpdf/models";
import { dimensionLayout, dimensionStyleOf, dimensionText } from "./dimensionLayout";
import { rememberDimensionExtras, resetDimensionExtrasForTests } from "./dimensionExtras";
import type { PageScale } from "./pageScaleStore";

const scale: PageScale = {
  scale: { factor: (0.0254 / 72) * 100, ratio: 100, unit: "m" },
  precision: 2,
  source: "user",
};

const length = (extra: Record<string, unknown> = {}) => ({
  id: "len-1",
  type: PdfAnnotationSubtype.LINE,
  custom: { markup: { v: 1, kind: "length" } },
  linePoints: { start: { x: 0, y: 0 }, end: { x: 72, y: 0 } },
  ...extra,
});

afterEach(resetDimensionExtrasForTests);

describe("dimensionStyleOf", () => {
  it("starts from Revu defaults", () => {
    expect(dimensionStyleOf(length())).toMatchObject({ leader: 10, extension: 2, caption: "inline", strokeWidth: 1 });
  });

  it("takes what a foreign dimension was saved with", () => {
    rememberDimensionExtras([["len-1", { leader: -8, extension: 0, caption: "none" }]]);
    const foreign = length({ custom: undefined, intent: "LineDimension", strokeWidth: 2 });
    expect(dimensionStyleOf(foreign)).toMatchObject({ leader: -8, extension: 0, caption: "none", strokeWidth: 2 });
  });

  it("prefers our own fields over what the file said", () => {
    rememberDimensionExtras([["len-1", { leader: -8, extension: 0, caption: "none" }]]);
    const own = length({ custom: { markup: { v: 1, kind: "length", leader: 25, caption: "top" } } });
    expect(dimensionStyleOf(own)).toMatchObject({ leader: 25, extension: 0, caption: "top" });
  });
});

describe("dimensionText and dimensionLayout", () => {
  it("measures on the page scale, or on paper without one", () => {
    expect(dimensionText(length(), scale)).toBe("2.54 m");
    expect(dimensionText(length(), null)).toBe("25.40 mm");
  });

  it("lays the Length out in y-down page points, with the leader override for a drag in progress", () => {
    const resting = dimensionLayout(length(), scale)!;
    const dragged = dimensionLayout(length(), scale, 30)!;
    expect(resting.text).toBe("2.54 m");
    expect(resting.geometry.line[0][0].y).toBeCloseTo(-10 + 1 * 0, 5);
    expect(dragged.geometry.middle.y).toBeCloseTo(-30, 5);
  });

  it("has no layout without two distinct points", () => {
    expect(dimensionLayout(length({ linePoints: undefined }), scale)).toBeNull();
    expect(dimensionLayout(length({ linePoints: { start: { x: 1, y: 1 }, end: { x: 1, y: 1 } } }), scale)).toBeNull();
  });
});
