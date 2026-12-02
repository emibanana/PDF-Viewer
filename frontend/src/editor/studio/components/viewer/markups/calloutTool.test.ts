import { afterEach, describe, expect, it } from "vitest";
import { PdfAnnotationSubtype } from "@embedpdf/models";
import { rememberCalloutShapes, resetCalloutShapesForTests } from "../../../services/markups/calloutShapes";
import { flatCalloutLine, isFlatCallout } from "./calloutTool";

const line = [
  { x: 0, y: 0 },
  { x: 5, y: 5 },
];

describe("isFlatCallout", () => {
  it("claims a callout with a leader and no rectangle differences", () => {
    expect(isFlatCallout({ type: PdfAnnotationSubtype.FREETEXT, calloutLine: line } as never)).toBe(true);
    expect(
      isFlatCallout({
        type: PdfAnnotationSubtype.FREETEXT,
        calloutLine: line,
        rectangleDifferences: { left: 0, top: 0, right: 0, bottom: 0 },
      } as never),
    ).toBe(true);
  });

  it("leaves our own callouts, plain text boxes and other markups to the vector renderers", () => {
    const rd = { left: 1, top: 1, right: 1, bottom: 1 };
    expect(isFlatCallout({ type: PdfAnnotationSubtype.FREETEXT, calloutLine: line, rectangleDifferences: rd } as never)).toBe(
      false,
    );
    expect(isFlatCallout({ type: PdfAnnotationSubtype.FREETEXT } as never)).toBe(false);
    expect(isFlatCallout({ type: PdfAnnotationSubtype.SQUARE, calloutLine: line } as never)).toBe(false);
  });
});

describe("flatCalloutLine", () => {
  afterEach(resetCalloutShapesForTests);
  const shape = {
    items: [],
    leader: [
      { x: 3, y: 3 },
      { x: 77, y: 151 },
    ],
    contents: "",
    fonts: {},
  };
  const callout = (origin: { x: number; y: number }, calloutLine = line) =>
    ({ id: "c1", type: PdfAnnotationSubtype.FREETEXT, rect: { origin, size: { width: 100, height: 200 } }, calloutLine }) as never;

  it("is null while the leader is where the shape puts it, and carries it along when the rectangle moved", () => {
    rememberCalloutShapes([["c1", shape]]);
    const home = [
      { x: 103, y: 63 },
      { x: 177, y: 211 },
    ];
    expect(flatCalloutLine(callout({ x: 100, y: 60 }, home))).toBeNull();
    expect(flatCalloutLine(callout({ x: 150, y: 90 }, home))).toEqual([
      { x: 153, y: 93 },
      { x: 227, y: 241 },
    ]);
  });

  it("leaves callouts whose shape was not read, or whose leader has another length, alone", () => {
    expect(flatCalloutLine(callout({ x: 0, y: 0 }))).toBeNull();
    rememberCalloutShapes([["c1", { ...shape, leader: shape.leader.slice(0, 1) }]]);
    expect(flatCalloutLine(callout({ x: 0, y: 0 }))).toBeNull();
  });
});
