import { describe, expect, it } from "vitest";
import { PdfAnnotationSubtype } from "@embedpdf/models";
import { calloutGeometry, isCloudAnnotation, isCloudToolId } from "./cloudModel";

describe("isCloudToolId", () => {
  it("knows the cloud tools and nothing else", () => {
    expect(isCloudToolId("cloudEllipse")).toBe(true);
    expect(isCloudToolId("measureArea")).toBe(false);
    expect(isCloudToolId(null)).toBe(false);
  });
});

describe("calloutGeometry", () => {
  const cloud = { origin: { x: 100, y: 100 }, size: { width: 100, height: 60 } };

  it("puts the box to the right with a level leader from the cloud's edge to the box", () => {
    const { textBox, calloutLine } = calloutGeometry(cloud, 612);
    expect(textBox.origin.x).toBeGreaterThan(200);
    expect(textBox.origin.y + textBox.size.height / 2).toBe(130);
    expect(calloutLine[0]).toEqual({ x: 200, y: 130 });
    expect(calloutLine[2]).toEqual({ x: textBox.origin.x, y: 130 });
  });

  it("moves to the left when there is no room on the right", () => {
    const wide = { origin: { x: 300, y: 100 }, size: { width: 100, height: 60 } };
    const { textBox, calloutLine } = calloutGeometry(wide, 450);
    expect(textBox.origin.x + textBox.size.width).toBeLessThan(300);
    expect(calloutLine[0].x).toBe(300);
  });

  it("goes below a cloud that leaves no room on either side", () => {
    const { textBox, calloutLine } = calloutGeometry(cloud, 300);
    expect(textBox.origin.y).toBeGreaterThan(160);
    expect(calloutLine[0]).toEqual({ x: 150, y: 160 });
  });

  it("makes rect cover the box and leader, and rectangleDifferences inset it back to the box", () => {
    const { rect, textBox, rectangleDifferences: rd } = calloutGeometry(cloud, 612);
    expect(rect.origin.x + rd.left).toBeCloseTo(textBox.origin.x);
    expect(rect.origin.y + rd.top).toBeCloseTo(textBox.origin.y);
    expect(rect.origin.x + rect.size.width - rd.right).toBeCloseTo(textBox.origin.x + textBox.size.width);
    expect(rect.origin.y + rect.size.height - rd.bottom).toBeCloseTo(textBox.origin.y + textBox.size.height);
    expect(rect.origin.x).toBeLessThanOrEqual(200);
  });
});

describe("isCloudAnnotation", () => {
  it("needs a shape subtype and a border intensity above zero", () => {
    expect(isCloudAnnotation({ type: PdfAnnotationSubtype.SQUARE, cloudyBorderIntensity: 2 })).toBe(true);
    expect(isCloudAnnotation({ type: PdfAnnotationSubtype.POLYGON, cloudyBorderIntensity: 1 })).toBe(true);
    expect(isCloudAnnotation({ type: PdfAnnotationSubtype.SQUARE, cloudyBorderIntensity: 0 })).toBe(false);
    expect(isCloudAnnotation({ type: PdfAnnotationSubtype.SQUARE })).toBe(false);
    expect(isCloudAnnotation({ type: PdfAnnotationSubtype.LINE, cloudyBorderIntensity: 2 })).toBe(false);
  });
});
