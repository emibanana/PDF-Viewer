import { describe, expect, it } from "vitest";
import { NO_IMAGE_EDIT, clampCrop, croppedRect, mergeImageEdit, refittedRect, uncroppedRect } from "./imageMarkup";

const full = { origin: { x: 100, y: 200 }, size: { width: 200, height: 100 } };

describe("image crop", () => {
  it("keeps the remaining part at the picture's scale and position", () => {
    const rect = croppedRect(full, { left: 0.1, top: 0.2, right: 0.25, bottom: 0 });
    expect(rect.origin).toEqual({ x: 120, y: 220 });
    expect(rect.size).toEqual({ width: 130, height: 80 });
  });

  it("is undone by uncroppedRect", () => {
    const crop = { left: 0.1, top: 0.2, right: 0.25, bottom: 0.05 };
    const back = uncroppedRect(croppedRect(full, crop), crop);
    expect(back.origin.x).toBeCloseTo(100);
    expect(back.origin.y).toBeCloseTo(200);
    expect(back.size.width).toBeCloseTo(200);
    expect(back.size.height).toBeCloseTo(100);
  });

  it("never lets opposite sides cut the picture away, favouring the side just changed", () => {
    expect(clampCrop({ left: 0.7, top: 0, right: 0.5, bottom: 0 }, "left")).toMatchObject({ left: 0.7, right: expect.closeTo(0.2) });
    expect(clampCrop({ left: 0.7, top: 0, right: 0.5, bottom: 0 }, "right")).toMatchObject({ right: 0.5, left: expect.closeTo(0.4) });
    expect(clampCrop({ left: -1, top: 2, right: 0, bottom: 0 }).top).toBe(0.9);
  });
});

describe("mergeImageEdit", () => {
  it("clamps opacity and border width", () => {
    const edit = mergeImageEdit(NO_IMAGE_EDIT, { opacity: 0, borderWidth: 500 });
    expect(edit.opacity).toBe(0.1);
    expect(edit.borderWidth).toBe(50);
  });
});

describe("refittedRect", () => {
  it("keeps width and corner and takes the new picture's aspect", () => {
    expect(refittedRect(full, 400, 100)).toEqual({ origin: full.origin, size: { width: 200, height: 50 } });
  });
});
