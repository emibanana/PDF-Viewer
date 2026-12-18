import { describe, expect, it } from "vitest";
import { PdfZoomMode } from "@embedpdf/models";
import type { PdfDestinationObject } from "@embedpdf/models";
import { destinationTop } from "@editor/components/viewer/destinationScroll";

const xyz = (y: number): PdfDestinationObject => ({
  pageIndex: 7,
  zoom: { mode: PdfZoomMode.XYZ, params: { x: 70, y, zoom: 0 } },
  view: [70, y, 0],
});

describe("destinationTop", () => {
  it("flips the PDF's bottom-up y to a distance from the page top, with headroom", () => {
    expect(destinationTop(xyz(658), 842)).toBe(842 - 658 - 16);
  });

  it("clamps to the page top", () => {
    expect(destinationTop(xyz(835), 842)).toBe(0);
  });

  it("has no position for a missing or off-page y", () => {
    expect(destinationTop(xyz(0), 842)).toBeUndefined();
    expect(destinationTop(xyz(5000), 842)).toBeUndefined();
    const fit: PdfDestinationObject = {
      pageIndex: 0,
      zoom: { mode: PdfZoomMode.FitPage },
      view: [],
    };
    expect(destinationTop(fit, 842)).toBeUndefined();
  });

  it("reads the top edge of a FitH destination", () => {
    const fitH: PdfDestinationObject = {
      pageIndex: 0,
      zoom: { mode: PdfZoomMode.FitHorizontal },
      view: [600],
    };
    expect(destinationTop(fitH, 842)).toBe(842 - 600 - 16);
  });
});
