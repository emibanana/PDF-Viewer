import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cancelMeasureDraft,
  clearMeasureDraft,
  clearOrphanedMeasureDraft,
  draftShape,
  getMeasureDraft,
  orthogonalFrom,
  rectangleCorners,
  registerDraftCanceller,
  resetMeasureDraftForTests,
  setMeasureDraft,
  type MeasureDraft,
} from "./measureDraft";

const metre = { factor: 1, ratio: 1, unit: "m" };

const draft = (patch: Partial<MeasureDraft>): MeasureDraft => ({
  pageIndex: 0,
  kind: "area",
  placed: [],
  cursor: null,
  rectangle: false,
  anchor: null,
  ...patch,
});

afterEach(resetMeasureDraftForTests);

describe("draftShape", () => {
  it("shows nothing until there is a segment", () => {
    expect(draftShape(draft({ placed: [{ x: 0, y: 0 }] }), metre)).toBeNull();
  });

  it("measures the live segment of a line", () => {
    const shape = draftShape(draft({ kind: "line", placed: [{ x: 0, y: 0 }], cursor: { x: 3, y: 4 } }), metre);
    expect(shape?.text).toBe("5.00 m");
    expect(shape?.closing).toBeNull();
    expect(shape?.textAt).toEqual({ x: 1.5, y: 2 });
  });

  it("closes an unenclosed area with a dotted side from the cursor back to the first point", () => {
    const placed = [
      { x: 0, y: 0 },
      { x: 4, y: 0 },
    ];
    const shape = draftShape(draft({ placed, cursor: { x: 4, y: 3 } }), metre);
    expect(shape?.path).toEqual([...placed, { x: 4, y: 3 }]);
    expect(shape?.closing).toEqual([
      { x: 4, y: 3 },
      { x: 0, y: 0 },
    ]);
    expect(shape?.text).toBe("6.00 sq m");
  });

  it("has no closing side while an area has fewer than three points, and reads its length", () => {
    const shape = draftShape(draft({ placed: [{ x: 0, y: 0 }], cursor: { x: 2, y: 0 } }), metre);
    expect(shape?.closing).toBeNull();
    expect(shape?.text).toBe("2.00 m");
  });

  it("draws a dragged rectangle closed and solid", () => {
    const placed = rectangleCorners({ x: 0, y: 0 }, { x: 2, y: 1 });
    const shape = draftShape(draft({ placed, rectangle: true }), metre);
    expect(shape?.path).toHaveLength(5);
    expect(shape?.closing).toBeNull();
    expect(shape?.text).toBe("2.00 sq m");
  });

  it("reads the angle once the third point is under the cursor", () => {
    const shape = draftShape(
      draft({
        kind: "angle",
        placed: [
          { x: 1, y: 0 },
          { x: 0, y: 0 },
        ],
        cursor: { x: 0, y: 1 },
      }),
      metre,
    );
    expect(shape?.text).toBe("90.0°");
  });

  it("measures a wall as its length and a curve along its spline", () => {
    const wall = draftShape(draft({ kind: "wall", placed: [{ x: 0, y: 0 }], cursor: { x: 0, y: 7 } }), metre);
    expect(wall?.text).toBe("7.00 m");
    const curve = draftShape(
      draft({
        kind: "curve",
        placed: [
          { x: 0, y: 0 },
          { x: 5, y: 5 },
        ],
        cursor: { x: 10, y: 0 },
      }),
      metre,
    );
    expect(curve?.path.length).toBeGreaterThan(3);
    expect(Number.parseFloat(curve?.text ?? "0")).toBeGreaterThan(14.14);
  });
});

describe("orthogonalFrom", () => {
  it("keeps the nearer axis", () => {
    expect(orthogonalFrom({ x: 10, y: 10 }, { x: 30, y: 12 })).toEqual({ x: 30, y: 10 });
    expect(orthogonalFrom({ x: 10, y: 10 }, { x: 12, y: 30 })).toEqual({ x: 10, y: 30 });
  });
});

describe("rectangleCorners", () => {
  it("returns the four corners in drawing order, and a square on request", () => {
    expect(rectangleCorners({ x: 0, y: 0 }, { x: 4, y: 2 })).toEqual([
      { x: 0, y: 0 },
      { x: 4, y: 0 },
      { x: 4, y: 2 },
      { x: 0, y: 2 },
    ]);
    expect(rectangleCorners({ x: 0, y: 0 }, { x: -4, y: 2 }, true)[2]).toEqual({ x: -4, y: 4 });
  });
});

describe("cancelMeasureDraft", () => {
  it("makes every handler forget its points, drops the draft and says there was one", () => {
    const cancel = vi.fn();
    registerDraftCanceller("0:measureArea", cancel);
    setMeasureDraft(draft({ placed: [{ x: 1, y: 1 }] }));
    expect(cancelMeasureDraft()).toBe(true);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(getMeasureDraft()).toBeNull();
  });

  it("reports false when nothing was being drawn, so Esc can disarm the tool", () => {
    expect(cancelMeasureDraft()).toBe(false);
  });

  it("clears only a draft on the page it is told", () => {
    setMeasureDraft(draft({ pageIndex: 2, placed: [{ x: 1, y: 1 }] }));
    clearMeasureDraft(1);
    expect(getMeasureDraft()).not.toBeNull();
    clearMeasureDraft(2);
    expect(getMeasureDraft()).toBeNull();
  });
});

describe("clearOrphanedMeasureDraft", () => {
  const live = draft({ pageIndex: 2, kind: "length", placed: [{ x: 1, y: 1 }], cursor: { x: 5, y: 5 } });

  it("drops the draft of a page whose handler is gone", () => {
    setMeasureDraft(live);
    clearOrphanedMeasureDraft(2);
    expect(getMeasureDraft()).toBeNull();
  });

  it("leaves another page's draft alone", () => {
    setMeasureDraft(live);
    clearOrphanedMeasureDraft(3);
    expect(getMeasureDraft()).not.toBeNull();
  });

  it("leaves a calibration draft, which the overlay owns", () => {
    setMeasureDraft({ ...live, kind: "calibrate" });
    clearOrphanedMeasureDraft(2);
    expect(getMeasureDraft()).not.toBeNull();
  });
});
