import { describe, expect, it } from "vitest";
import { PdfAnnotationSubtype } from "@embedpdf/models";
import { isCloudAnnotation, isCloudToolId } from "./cloudModel";

describe("isCloudToolId", () => {
  it("knows the cloud tools and nothing else", () => {
    expect(isCloudToolId("cloudEllipse")).toBe(true);
    expect(isCloudToolId("measureArea")).toBe(false);
    expect(isCloudToolId(null)).toBe(false);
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
