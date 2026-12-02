import { describe, expect, it, vi } from "vitest";
import { PdfAnnotationSubtype } from "@embedpdf/models";
import type { AnnotationTool } from "@embedpdf/plugin-annotation";
import { CALLOUT_APPEARANCE_TOOL_ID, isFlatCallout, registerCalloutAppearanceTool } from "./calloutTool";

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

describe("registerCalloutAppearanceTool", () => {
  it("adds one tool that draws from the appearance stream, and does it once", () => {
    const tools = new Map<string, AnnotationTool>([
      ["text", { id: "text", behavior: { editAfterCreate: true } } as AnnotationTool],
    ]);
    const api = {
      getTool: (id: string) => tools.get(id),
      addTool: vi.fn((tool: AnnotationTool) => void tools.set(tool.id, tool)),
    };
    registerCalloutAppearanceTool(api);
    registerCalloutAppearanceTool(api);
    expect(api.addTool).toHaveBeenCalledTimes(1);
    const tool = tools.get(CALLOUT_APPEARANCE_TOOL_ID) as AnnotationTool;
    expect(tool.behavior?.useAppearanceStream).toBe(true);
    expect(tool.matchScore({ type: PdfAnnotationSubtype.FREETEXT, calloutLine: line } as never)).toBeGreaterThan(10);
    expect(tool.matchScore({ type: PdfAnnotationSubtype.FREETEXT } as never)).toBe(0);
  });
});
