import { describe, expect, it } from "vitest";
import { clientDeltaToPagePoints, dragCrop } from "./imageCropDrag";
import { NO_CROP } from "./imageMarkup";

const size = { width: 200, height: 100 };

describe("clientDeltaToPagePoints", () => {
  it("divides by the zoom", () => {
    expect(clientDeltaToPagePoints({ x: 30, y: -10 }, 0, 2)).toEqual({ x: 15, y: -5 });
  });

  it.each([
    [1, { x: 0, y: -10 }],
    [2, { x: -10, y: 0 }],
    [3, { x: 0, y: 10 }],
  ] as const)("turns a rightward drag back into page space on a page rotated %i quarter turns", (turns, expected) => {
    const point = clientDeltaToPagePoints({ x: 10, y: 0 }, turns, 1);
    expect(point.x).toBeCloseTo(expected.x);
    expect(point.y).toBeCloseTo(expected.y);
  });

  it("is the same point on screen whatever the zoom and rotation, once the zoom is divided out", () => {
    const sideways = clientDeltaToPagePoints({ x: 0, y: 40 }, 1, 4);
    expect(sideways.x).toBeCloseTo(10);
    expect(sideways.y).toBeCloseTo(0);
  });
});

describe("dragCrop", () => {
  it("converts a page-point drag into a fraction of the whole picture", () => {
    expect(dragCrop(NO_CROP, "w", { x: 20, y: 99 }, size)).toEqual({ left: 0.1, top: 0, right: 0, bottom: 0 });
    expect(dragCrop(NO_CROP, "s", { x: 99, y: -25 }, size)).toEqual({ left: 0, top: 0, right: 0, bottom: 0.25 });
  });

  it("moves two sides for a corner and adds to the crop already there", () => {
    const start = { left: 0.1, top: 0.1, right: 0.1, bottom: 0.1 };
    const crop = dragCrop(start, "ne", { x: -20, y: 10 }, size);
    expect(crop.right).toBeCloseTo(0.2);
    expect(crop.top).toBeCloseTo(0.2);
    expect(crop.left).toBe(0.1);
    expect(crop.bottom).toBe(0.1);
  });

  it("uncrops when dragged outward, and stops at the picture's edge", () => {
    const start = { left: 0.2, top: 0, right: 0, bottom: 0 };
    expect(dragCrop(start, "w", { x: -20, y: 0 }, size).left).toBeCloseTo(0.1);
    expect(dragCrop(start, "w", { x: -500, y: 0 }, size).left).toBe(0);
  });

  it("stops the dragged side before it reaches the opposite one, which never moves", () => {
    const start = { left: 0, top: 0.3, right: 0.5, bottom: 0.2 };
    const crop = dragCrop(start, "w", { x: 190, y: 0 }, size);
    expect(crop.left).toBeCloseTo(0.4);
    expect(crop.right).toBe(0.5);
    const fromRight = dragCrop(start, "e", { x: -400, y: 0 }, size);
    expect(fromRight.right).toBeCloseTo(0.9);
    expect(fromRight.left).toBe(0);
  });

  it("clamps each axis of a corner on its own", () => {
    const start = { left: 0.2, top: 0.5, right: 0.2, bottom: 0.3 };
    const crop = dragCrop(start, "nw", { x: -50, y: 90 }, size);
    expect(crop.left).toBeCloseTo(0);
    expect(crop.top).toBeCloseTo(0.6);
    expect(crop.right).toBe(0.2);
    expect(crop.bottom).toBe(0.3);
  });

  it("leaves the crop alone for a picture with no size", () => {
    expect(dragCrop(NO_CROP, "e", { x: 5, y: 5 }, { width: 0, height: 0 })).toEqual(NO_CROP);
  });
});
