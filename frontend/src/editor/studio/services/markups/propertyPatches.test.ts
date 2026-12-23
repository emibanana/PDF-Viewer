import { LINE_STYLE_KINDS } from "../../../core/components/annotation/shared/annotationStyle";
import { describe, expect, it } from "vitest";
import {
  PdfAnnotationBorderStyle,
  PdfAnnotationLineEnding,
  PdfAnnotationSubtype,
} from "@embedpdf/models";
import {
  appearancePatch,
  commentPatch,
  dimensionPatch,
  extentPatch,
  hasFill,
  isHiddenAnnotation,
  labelPatch,
  readAppearance,
  resetCommentPatch,
  richTextPatch,
  type PropertyAnnotation,
} from "./propertyPatches";
import { readMarkupCustom } from "./markupModel";

const scale = {
  scale: { factor: 0.1, ratio: 100, unit: "m" },
  precision: 2,
  source: "user" as const,
};

function wall(extra: Partial<PropertyAnnotation> = {}): PropertyAnnotation {
  return {
    type: PdfAnnotationSubtype.POLYLINE,
    vertices: [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
    ],
    strokeColor: "#e53935",
    color: "#e53935",
    opacity: 1,
    strokeWidth: 2,
    strokeStyle: PdfAnnotationBorderStyle.SOLID,
    contents: "10.00 sq m",
    custom: { markup: { v: 1, kind: "wall", height: 1 } },
    ...extra,
  };
}

function area(extra: Partial<PropertyAnnotation> = {}): PropertyAnnotation {
  return {
    type: PdfAnnotationSubtype.POLYGON,
    vertices: [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
    ],
    strokeColor: "#e53935",
    color: "#ff8a80",
    opacity: 0.6,
    strokeWidth: 2,
    strokeStyle: PdfAnnotationBorderStyle.SOLID,
    custom: { markup: { v: 1, kind: "area" } },
    ...extra,
  };
}

describe("cloud intensity", () => {
  const square = (
    extra: Partial<PropertyAnnotation> = {},
  ): PropertyAnnotation => ({
    type: PdfAnnotationSubtype.SQUARE,
    strokeColor: "#e53935",
    color: "transparent",
    opacity: 1,
    strokeWidth: 2,
    ...extra,
  });

  it("reads 0 for a plain shape and the stored intensity for a cloud", () => {
    expect(readAppearance(square()).cloudIntensity).toBe(0);
    expect(
      readAppearance(square({ cloudyBorderIntensity: 2 })).cloudIntensity,
    ).toBe(2);
  });

  it("is absent on a measurement, whose outline stays plain", () => {
    expect(readAppearance(area())).not.toHaveProperty("cloudIntensity");
  });

  it("writes the border intensity and nothing else", () => {
    expect(appearancePatch(square(), { cloudIntensity: 1 })).toEqual({
      cloudyBorderIntensity: 1,
    });
  });

  it("ignores the field on shapes that cannot be clouds", () => {
    expect(appearancePatch(wall(), { cloudIntensity: 1 })).toEqual({});
  });
});

describe("readAppearance", () => {
  it("reads fill only for closed shapes", () => {
    expect(readAppearance(area())).toEqual({
      strokeColor: "#e53935",
      fillColor: "#ff8a80",
      opacity: 0.6,
      strokeWidth: 2,
      lineStyle: "solid",
    });
    expect(readAppearance(wall()).fillColor).toBeUndefined();
    expect(hasFill(wall())).toBe(false);
    expect(hasFill(area())).toBe(true);
  });

  it("reads only what an annotation has", () => {
    expect(readAppearance({ type: PdfAnnotationSubtype.TEXT })).toEqual({});
  });
});

describe("appearancePatch on a line", () => {
  const line = (
    extra: Partial<PropertyAnnotation> = {},
  ): PropertyAnnotation => ({
    type: PdfAnnotationSubtype.LINE,
    strokeColor: "#000000",
    opacity: 1,
    strokeWidth: 2,
    strokeStyle: PdfAnnotationBorderStyle.SOLID,
    ...extra,
  });

  it("pins the endings to none when the line has none, so regenerating adds no arrowheads", () => {
    expect(appearancePatch(line(), { strokeWidth: 3 })).toMatchObject({
      strokeWidth: 3,
      lineEndings: {
        start: PdfAnnotationLineEnding.None,
        end: PdfAnnotationLineEnding.None,
      },
    });
  });

  it("leaves endings the line already has, and writes nothing when nothing changes", () => {
    const arrows = {
      start: PdfAnnotationLineEnding.OpenArrow,
      end: PdfAnnotationLineEnding.ClosedArrow,
    };
    expect(
      appearancePatch(line({ lineEndings: arrows }), { strokeWidth: 3 }),
    ).not.toHaveProperty("lineEndings");
    expect(appearancePatch(line(), {})).toEqual({});
  });
});

describe("appearancePatch", () => {
  it("changes the stroke colour and opacity", () => {
    expect(
      appearancePatch(area(), { strokeColor: "#000000", opacity: 0.25 }),
    ).toEqual({
      strokeColor: "#000000",
      opacity: 0.25,
    });
  });

  it("clamps opacity to 10%..100% so a markup never becomes invisible", () => {
    expect(appearancePatch(area(), { opacity: 3 })).toEqual({ opacity: 1 });
    expect(appearancePatch(area(), { opacity: -1 })).toEqual({ opacity: 0.1 });
    expect(appearancePatch(area(), { opacity: 0 })).toEqual({ opacity: 0.1 });
  });

  it("ignores a fill colour on an open shape", () => {
    expect(appearancePatch(wall(), { fillColor: "#fff" })).toEqual({});
  });

  it("sets the fill of a closed shape through `color`", () => {
    expect(appearancePatch(area(), { fillColor: "#112233" })).toEqual({
      color: "#112233",
    });
  });

  it("makes a line dashed with a pattern that follows the width", () => {
    expect(appearancePatch(wall(), { lineStyle: "dashed" })).toEqual({
      strokeStyle: PdfAnnotationBorderStyle.DASHED,
      strokeDashArray: [6, 4],
    });
  });

  it("re-derives the dash pattern when a dashed line changes width", () => {
    const dashed = wall({
      strokeStyle: PdfAnnotationBorderStyle.DASHED,
      strokeDashArray: [6, 4],
    });
    expect(appearancePatch(dashed, { strokeWidth: 4 })).toEqual({
      strokeWidth: 4,
      strokeDashArray: [12, 8],
      strokeStyle: PdfAnnotationBorderStyle.DASHED,
    });
  });

  it("leaves the dash alone when a solid line changes width", () => {
    expect(appearancePatch(wall(), { strokeWidth: 5 })).toEqual({
      strokeWidth: 5,
    });
  });

  it("clears the dash pattern when going back to solid", () => {
    const patch = appearancePatch(
      wall({ strokeStyle: PdfAnnotationBorderStyle.DASHED }),
      { lineStyle: "solid" },
    );
    expect(patch).toEqual({
      strokeStyle: PdfAnnotationBorderStyle.SOLID,
      strokeDashArray: undefined,
    });
    expect("strokeDashArray" in patch).toBe(true);
  });
});

describe("line styles", () => {
  it("reads every offered style back as itself, at any width", () => {
    for (const style of LINE_STYLE_KINDS)
      for (const strokeWidth of [0.5, 1, 2.5]) {
        const patch = appearancePatch(wall({ strokeWidth }), {
          lineStyle: style,
        });
        expect(readAppearance(wall({ strokeWidth, ...patch })).lineStyle).toBe(
          style,
        );
      }
  });
});

describe("commentPatch", () => {
  it("marks the comment of our own markup as the user's", () => {
    const patch = commentPatch(wall(), "check on site", scale);
    expect(patch.contents).toBe("check on site");
    expect(readMarkupCustom(patch.custom)?.manualContents).toBe(true);
    expect(readMarkupCustom(patch.custom)?.height).toBe(1);
  });

  it("writes a plain comment on an annotation that is not ours", () => {
    expect(
      commentPatch({ type: PdfAnnotationSubtype.TEXT }, "hello", null),
    ).toEqual({ contents: "hello" });
  });

  it("clearing the comment of our markup restores the measured value", () => {
    const typed = wall({
      contents: "mine",
      custom: {
        markup: { v: 1, kind: "wall", height: 1, manualContents: true },
      },
    });
    const patch = commentPatch(typed, "", scale);
    expect(readMarkupCustom(patch.custom)?.manualContents).toBeUndefined();
    expect(patch.contents).toBe("10.00 sq m");
  });
});

describe("resetCommentPatch", () => {
  it("re-derives the value even when the typed text happens to equal it", () => {
    const typed = wall({
      contents: "10.00 sq m",
      custom: {
        markup: { v: 1, kind: "wall", height: 1, manualContents: true },
      },
    });
    const patch = resetCommentPatch(typed, scale);
    expect(patch.contents).toBe("10.00 sq m");
    expect(readMarkupCustom(patch.custom)?.manualContents).toBeUndefined();
  });
});

describe("labelPatch", () => {
  it("stores the label under custom.markup and removes it when emptied", () => {
    const set = labelPatch(wall(), "Level 2");
    expect(readMarkupCustom(set?.custom)?.label).toBe("Level 2");
    const cleared = labelPatch({ ...wall(), custom: set?.custom }, "");
    expect(readMarkupCustom(cleared?.custom)?.label).toBeUndefined();
  });

  it("has nowhere to keep a label on an annotation that is not ours", () => {
    expect(labelPatch({ type: PdfAnnotationSubtype.TEXT }, "x")).toBeNull();
  });
});

describe("extentPatch", () => {
  it("sets the wall height and keeps the other fields", () => {
    const patch = extentPatch(wall(), "height", 2.7);
    expect(readMarkupCustom(patch?.custom)).toMatchObject({
      kind: "wall",
      height: 2.7,
    });
  });

  it("refuses values that are not positive numbers", () => {
    expect(extentPatch(wall(), "height", 0)).toBeNull();
    expect(extentPatch(wall(), "height", Number.NaN)).toBeNull();
    expect(extentPatch(wall(), "height", -1)).toBeNull();
  });

  it("only applies to our own markups", () => {
    expect(
      extentPatch({ type: PdfAnnotationSubtype.POLYLINE }, "height", 3),
    ).toBeNull();
  });
});

describe("isHiddenAnnotation", () => {
  it("is true for hidden, noView and invisible", () => {
    expect(isHiddenAnnotation({ flags: ["hidden"] })).toBe(true);
    expect(isHiddenAnnotation({ flags: ["print", "noView"] })).toBe(true);
    expect(isHiddenAnnotation({ flags: ["invisible"] })).toBe(true);
  });

  it("is false otherwise", () => {
    expect(isHiddenAnnotation({ flags: ["print"] })).toBe(false);
    expect(isHiddenAnnotation({})).toBe(false);
  });
});

describe("dimensionPatch", () => {
  const length = () => ({
    type: PdfAnnotationSubtype.LINE,
    custom: { markup: { v: 1, kind: "length", leader: 10 } },
    linePoints: { start: { x: 0, y: 0 }, end: { x: 50, y: 0 } },
  });

  it("writes the changed field together with the rest of the style", () => {
    expect(dimensionPatch(length(), { leader: -12 })).toEqual({
      custom: {
        markup: {
          v: 1,
          kind: "length",
          leader: -12,
          extension: 2,
          caption: "inline",
        },
      },
    });
    expect(dimensionPatch(length(), { caption: "none" })?.custom).toEqual({
      markup: {
        v: 1,
        kind: "length",
        leader: 10,
        extension: 2,
        caption: "none",
      },
    });
  });

  it("refuses what cannot be drawn, and annotations that are not a Length", () => {
    expect(dimensionPatch(length(), { leader: Number.NaN })).toBeNull();
    expect(dimensionPatch(length(), { extension: -1 })).toBeNull();
    expect(
      dimensionPatch(
        {
          type: PdfAnnotationSubtype.LINE,
          custom: { markup: { v: 1, kind: "line" } },
        },
        { leader: 4 },
      ),
    ).toBeNull();
  });
});

describe("styled text boxes", () => {
  const styled = [[{ text: "Hi ", bold: true }, { text: "there" }]];
  const textBox = {
    type: PdfAnnotationSubtype.FREETEXT,
    contents: "Hi there",
    custom: { richText: { v: 1, paragraphs: styled } },
  };

  it("stores the runs in custom and their plain text in contents", () => {
    const patch = richTextPatch(
      { type: PdfAnnotationSubtype.FREETEXT, custom: { other: 1 } },
      styled,
    );
    expect(patch.contents).toBe("Hi there");
    expect(patch.custom).toEqual({
      other: 1,
      richText: { v: 1, paragraphs: styled },
    });
  });

  it("stores nothing extra for unstyled text", () => {
    expect(
      richTextPatch({ type: PdfAnnotationSubtype.FREETEXT }, [
        [{ text: "plain" }],
      ]).custom,
    ).toEqual({});
  });

  it("drops the styling when the plain text is typed over, and keeps it when unchanged", () => {
    const changed = commentPatch(textBox, "Something else", null);
    expect(changed.contents).toBe("Something else");
    expect(changed.custom).toEqual({ richText: { v: 1, paragraphs: [] } });
    expect(commentPatch(textBox, "Hi there", null)).toEqual({
      contents: "Hi there",
    });
  });
});
