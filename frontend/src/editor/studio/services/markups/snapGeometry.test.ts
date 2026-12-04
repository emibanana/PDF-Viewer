import { describe, expect, it } from "vitest";
import { ALL_SNAP_MODES, buildSnapIndex, findSnap, intersectSegments, type SnapSegment } from "./snapGeometry";
import { segmentsFromOperatorList, type PathOperatorCodes } from "./snapPaths";

const line = (ax: number, ay: number, bx: number, by: number): SnapSegment => ({
  a: { x: ax, y: ay },
  b: { x: bx, y: by },
  endA: true,
  endB: true,
  curve: false,
});

describe("findSnap", () => {
  const index = buildSnapIndex([line(0, 0, 100, 0), line(50, -50, 50, 50), line(0, 100, 100, 100)]);

  it("prefers an endpoint over the line through it", () => {
    expect(findSnap(index, { x: 3, y: 2 }, 10)).toEqual({ point: { x: 0, y: 0 }, kind: "endpoint" });
  });

  it("finds the crossing of two lines", () => {
    expect(findSnap(index, { x: 52, y: 3 }, 10)).toEqual({ point: { x: 50, y: 0 }, kind: "intersection" });
  });

  it("finds a midpoint when no corner or crossing is in reach", () => {
    expect(findSnap(index, { x: 49, y: 96 }, 10)).toEqual({ point: { x: 50, y: 100 }, kind: "midpoint" });
  });

  it("falls back to the nearest point along a line", () => {
    expect(findSnap(index, { x: 80, y: 4 }, 10)).toEqual({ point: { x: 80, y: 0 }, kind: "nearest" });
  });

  it("returns null out of reach and when the kind is switched off", () => {
    expect(findSnap(index, { x: 80, y: 40 }, 10)).toBeNull();
    expect(findSnap(index, { x: 80, y: 4 }, 10, { ...ALL_SNAP_MODES, nearest: false })).toBeNull();
  });

  it("with an axis, snaps where the axis crosses a line", () => {
    expect(findSnap(index, { x: 53, y: 40 }, 10, ALL_SNAP_MODES, "horizontal")).toEqual({
      point: { x: 50, y: 40 },
      kind: "nearest",
    });
    expect(findSnap(index, { x: 40, y: 53 }, 10, ALL_SNAP_MODES, "vertical")).toBeNull();
  });

  it("with an axis, keeps a feature's coordinate along the axis and the pointer's across it", () => {
    expect(findSnap(index, { x: 97, y: 3 }, 10, ALL_SNAP_MODES, "horizontal")).toEqual({
      point: { x: 100, y: 3 },
      kind: "endpoint",
    });
    expect(findSnap(index, { x: 80, y: 40 }, 10, ALL_SNAP_MODES, "horizontal")).toBeNull();
  });

  it("snaps to the centre line of a thick line instead of its surface", () => {
    const bar = buildSnapIndex([line(0, 0, 100, 0), line(0, 6, 100, 6)]);
    const modes = { ...ALL_SNAP_MODES, nearest: false };
    expect(findSnap(bar, { x: 70, y: 1 }, 10, modes)).toEqual({ point: { x: 70, y: 3 }, kind: "centre" });
    expect(findSnap(bar, { x: 50, y: 0.5 }, 10, modes)?.kind).toBe("centre");
    expect(findSnap(bar, { x: 70, y: 1 }, 10, { ...modes, centre: false })).toBeNull();
  });

  it("does not pair edges that are too far apart to be one line", () => {
    const wide = buildSnapIndex([line(0, 0, 100, 0), line(0, 40, 100, 40)]);
    expect(findSnap(wide, { x: 70, y: 3 }, 10, { ...ALL_SNAP_MODES, nearest: false })).toBeNull();
  });

  it("does not treat the inside of a flattened curve as an endpoint or midpoint", () => {
    const curve: SnapSegment[] = [
      { ...line(0, 0, 10, 10), endB: false, curve: true },
      { ...line(10, 10, 20, 10), endA: false, curve: true },
    ];
    const curved = buildSnapIndex(curve);
    expect(findSnap(curved, { x: 11, y: 10 }, 5, { ...ALL_SNAP_MODES, intersection: false })?.kind).toBe("nearest");
  });
});

describe("intersectSegments", () => {
  it("ignores parallel and non-reaching segments", () => {
    expect(intersectSegments(line(0, 0, 10, 0), line(0, 5, 10, 5))).toBeNull();
    expect(intersectSegments(line(0, 0, 10, 0), line(20, -5, 20, 5))).toBeNull();
  });
});

describe("segmentsFromOperatorList", () => {
  const codes: PathOperatorCodes = {
    save: 10,
    restore: 11,
    transform: 12,
    constructPath: 91,
    endPath: 28,
    paintFormXObjectBegin: 74,
    paintFormXObjectEnd: 75,
  };
  const identity = [1, 0, 0, 1, 0, 0] as const;
  const stroke = 20;

  it("reads a rectangle's four sides and applies the current matrix", () => {
    const data = new Float32Array([0, 0, 0, 1, 10, 0, 1, 10, 5, 1, 0, 5, 4]);
    const segments = segmentsFromOperatorList(
      [codes.save, codes.transform, codes.constructPath, codes.restore],
      [null, [1, 0, 0, 1, 100, 200], [stroke, [data], null], null],
      codes,
      identity,
    );
    expect(segments).toHaveLength(4);
    expect(segments[0].a).toEqual({ x: 100, y: 200 });
    expect(segments[1].b).toEqual({ x: 110, y: 205 });
  });

  it("skips clip-only paths and restores the matrix after restore", () => {
    const data = new Float32Array([0, 0, 0, 1, 10, 0]);
    const segments = segmentsFromOperatorList(
      [codes.constructPath, codes.save, codes.transform, codes.restore, codes.constructPath],
      [[codes.endPath, [data], null], null, [1, 0, 0, 1, 50, 50], null, [stroke, [data], null]],
      codes,
      identity,
    );
    expect(segments).toHaveLength(1);
    expect(segments[0].a).toEqual({ x: 0, y: 0 });
  });

  it("flattens a curve into pieces whose only true ends are the curve's", () => {
    const data = new Float32Array([0, 0, 0, 2, 0, 10, 10, 10, 10, 0]);
    const segments = segmentsFromOperatorList([codes.constructPath], [[stroke, [data], null]], codes, identity);
    expect(segments.length).toBeGreaterThan(2);
    expect(segments.every((segment) => segment.curve)).toBe(true);
    expect(segments.filter((segment) => segment.endA)).toHaveLength(1);
    expect(segments.filter((segment) => segment.endB)).toHaveLength(1);
  });
});
