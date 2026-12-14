import { describe, expect, it } from "vitest";
import { PdfAnnotationSubtype } from "@embedpdf/models";
import { calloutGeometry, cloudSizeWrite, cloudVertices, isCloudAnnotation, isCloudToolId, nearestEdgePoint } from "./cloudModel";

describe("isCloudToolId", () => {
  it("knows the cloud tools and nothing else", () => {
    expect(isCloudToolId("cloudEllipse")).toBe(true);
    expect(isCloudToolId("measureArea")).toBe(false);
    expect(isCloudToolId(null)).toBe(false);
  });
});

describe("calloutGeometry", () => {
  const cloud = { origin: { x: 100, y: 100 }, size: { width: 100, height: 60 } };

  it("starts the leader on the cloud's outline and ends it level in the middle of the box's near side", () => {
    const { textBox, calloutLine } = calloutGeometry(cloud, { x: 300, y: 130 });
    expect(calloutLine[0]).toEqual({ x: 200, y: 130 });
    expect(calloutLine[1]).toEqual({ x: 300 - 19.8, y: 130 });
    expect(calloutLine[2]).toEqual({ x: 300, y: 130 });
    expect(textBox.origin).toEqual({ x: 300, y: 130 - textBox.size.height / 2 });
  });

  it("puts the box to the left of the pointer when the pointer is left of the cloud", () => {
    const { textBox, calloutLine } = calloutGeometry(cloud, { x: 40, y: 130 });
    expect(calloutLine[0]).toEqual({ x: 100, y: 130 });
    expect(calloutLine[2]).toEqual({ x: 40, y: 130 });
    expect(textBox.origin.x + textBox.size.width).toBe(40);
    expect(calloutLine[1].x).toBeCloseTo(40 + 19.8);
  });

  it("makes rect cover the box and leader, and rectangleDifferences inset it back to the box", () => {
    const { rect, textBox, rectangleDifferences: rd } = calloutGeometry(cloud, { x: 300, y: 130 });
    expect(rect.origin.x + rd.left).toBeCloseTo(textBox.origin.x);
    expect(rect.origin.y + rd.top).toBeCloseTo(textBox.origin.y);
    expect(rect.origin.x + rect.size.width - rd.right).toBeCloseTo(textBox.origin.x + textBox.size.width);
    expect(rect.origin.y + rect.size.height - rd.bottom).toBeCloseTo(textBox.origin.y + textBox.size.height);
    expect(rect.origin.x).toBeLessThanOrEqual(200);
  });
});

describe("nearestEdgePoint", () => {
  const rect = { origin: { x: 0, y: 0 }, size: { width: 100, height: 60 } };

  it("clamps an outside point onto the outline", () => {
    expect(nearestEdgePoint(rect, { x: 150, y: 20 })).toEqual({ x: 100, y: 20 });
    expect(nearestEdgePoint(rect, { x: 150, y: 90 })).toEqual({ x: 100, y: 60 });
  });

  it("moves an inside point to the closest side", () => {
    expect(nearestEdgePoint(rect, { x: 90, y: 30 })).toEqual({ x: 100, y: 30 });
    expect(nearestEdgePoint(rect, { x: 50, y: 5 })).toEqual({ x: 50, y: 0 });
  });
});

describe("cloudVertices", () => {
  it("lists the corners top left, bottom left, bottom right, top right", () => {
    expect(cloudVertices({ origin: { x: 10, y: 20 }, size: { width: 30, height: 40 } })).toEqual([
      { x: 10, y: 20 },
      { x: 10, y: 60 },
      { x: 40, y: 60 },
      { x: 40, y: 20 },
    ]);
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

describe("cloudSizeWrite", () => {
  const cloud = (room: number, intensity = 2) => ({
    type: PdfAnnotationSubtype.POLYGON,
    cloudyBorderIntensity: intensity,
    strokeWidth: 2,
    vertices: cloudVertices({ origin: { x: 100, y: 100 }, size: { width: 100, height: 60 } }),
    rect: { origin: { x: 100 - room, y: 100 - room }, size: { width: 100 + 2 * room, height: 60 + 2 * room } },
  });

  it("draws with the intensity that fills the room the file left around the shape", () => {
    expect(cloudSizeWrite(cloud(26))).toEqual({ cloudyBorderIntensity: 6, custom: { cloud: { file: 2, drawn: 6 } } });
  });

  it("leaves a cloud the engine sized, and a plain polygon, alone", () => {
    expect(cloudSizeWrite(cloud(10))).toBeNull();
    expect(cloudSizeWrite(cloud(26, 0))).toBeNull();
  });
});
