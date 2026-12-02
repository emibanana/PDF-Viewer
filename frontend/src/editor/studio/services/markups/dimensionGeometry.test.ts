import { describe, expect, it } from "vitest";
import {
  DEFAULT_DIMENSION_STYLE,
  captionWidth,
  dimensionGeometry,
  leaderFromPoint,
  type DimensionStyle,
} from "./dimensionGeometry";

const close = (actual: number, expected: number, digits = 2) => expect(actual).toBeCloseTo(expected, digits);

describe("dimensionGeometry", () => {
  // The "7,835.30 mm" Length Revu saved in Declared Design_Hydraulic - TAKEOFF.pdf (PDF space, y up).
  const revu = {
    start: { x: 946.8606, y: 1330.94202 },
    end: { x: 946.8606, y: 1465.552 },
    style: { ...DEFAULT_DIMENSION_STYLE, leader: 10, extension: 2, strokeWidth: 1 } satisfies DimensionStyle,
    text: "7,835.30 mm",
  };

  it("lays out the leaders, arrows and caption gap the way Revu's appearance stream does", () => {
    const g = dimensionGeometry(revu.start, revu.end, revu.style, revu.text, false)!;

    close(g.leaders[0][1].x, 934.8606);
    close(g.leaders[0][1].y, 1330.942);
    close(g.leaders[1][1].y, 1465.552);

    expect(g.line).toHaveLength(2);
    close(g.line[0][0].x, 936.8606);
    close(g.line[0][0].y, 1331.942);
    close(g.line[0][1].y, 1361.231);
    close(g.line[1][0].y, 1435.263);
    close(g.line[1][1].y, 1464.552);

    const [first, second] = g.arrows;
    close(first[0].y, 1331.942);
    expect([first[1].x, first[2].x].sort()).toEqual([expect.closeTo(932.3606, 3), expect.closeTo(941.3606, 3)]);
    close(first[1].y, 1339.742);
    close(second[0].y, 1464.552);
    close(second[1].y, 1456.752);
  });

  it("reads the caption along the line, upright, centred on it", () => {
    const g = dimensionGeometry(revu.start, revu.end, revu.style, revu.text, false)!;
    expect(g.caption).not.toBeNull();
    close(g.caption!.angle, Math.PI / 2, 6);
    close(g.caption!.center.y, (revu.start.y + revu.end.y) / 2);
    close(g.caption!.width, 70.03, 1);
  });

  it("puts the dimension line on the other side for a negative leader", () => {
    const g = dimensionGeometry(revu.start, revu.end, { ...revu.style, leader: -10 }, revu.text, false)!;
    close(g.line[0][0].x, 956.8606);
    close(g.leaders[0][1].x, 958.8606);
  });

  it("mirrors the side in a y-down space, so the same dimension reads the same on screen", () => {
    const flipY = (y: number) => 1683.78 - y;
    const up = dimensionGeometry(revu.start, revu.end, revu.style, revu.text, false)!;
    const down = dimensionGeometry(
      { x: revu.start.x, y: flipY(revu.start.y) },
      { x: revu.end.x, y: flipY(revu.end.y) },
      revu.style,
      revu.text,
      true,
    )!;
    close(down.line[0][0].x, up.line[0][0].x);
    close(down.leaders[0][1].x, up.leaders[0][1].x);
  });

  it("keeps the caption upright whichever way the line points", () => {
    const left = dimensionGeometry({ x: 200, y: 100 }, { x: 0, y: 100 }, revu.style, "5.00 m", true)!;
    close(left.caption!.angle, 0, 6);
    const down = dimensionGeometry({ x: 0, y: 0 }, { x: 0, y: 200 }, revu.style, "5.00 m", true)!;
    close(down.caption!.angle, Math.PI / 2, 6);
    const up = dimensionGeometry({ x: 0, y: 200 }, { x: 0, y: 0 }, revu.style, "5.00 m", true)!;
    close(up.caption!.angle, Math.PI / 2, 6);
  });

  it("keeps the caption upright on the page as displayed, whichever way the page is turned", () => {
    const vertical = (turns: number, yDown: boolean) =>
      dimensionGeometry({ x: 0, y: 0 }, { x: 0, y: 200 }, revu.style, "5.00 m", yDown, turns)!.caption!.angle;
    // A page turned a quarter clockwise reads a line going up the page left to right.
    close(vertical(1, false), Math.PI / 2, 6);
    close(vertical(1, true), -Math.PI / 2, 6);
    close(vertical(3, true), Math.PI / 2, 6);
    const flipped = dimensionGeometry({ x: 0, y: 100 }, { x: 200, y: 100 }, revu.style, "5.00 m", true, 2)!;
    close(Math.abs(flipped.caption!.angle), Math.PI, 6);
  });

  it("moves a caption that does not fit above the line instead of breaking it", () => {
    const g = dimensionGeometry({ x: 0, y: 0 }, { x: 40, y: 0 }, revu.style, "123,456.78 mm", true)!;
    expect(g.line).toHaveLength(1);
    expect(g.caption!.center.y).toBeLessThan(g.middle.y);
  });

  it("draws no leaders without an offset and no caption when told none", () => {
    const g = dimensionGeometry({ x: 0, y: 0 }, { x: 100, y: 0 }, { ...revu.style, leader: 0, extension: 0, caption: "none" }, "x", true)!;
    expect(g.leaders).toEqual([]);
    expect(g.caption).toBeNull();
    expect(g.line).toHaveLength(1);
  });

  it("returns null for two coincident points", () => {
    expect(dimensionGeometry({ x: 5, y: 5 }, { x: 5, y: 5 }, revu.style, "0", true)).toBeNull();
  });

  it("bounds every part", () => {
    const g = dimensionGeometry({ x: 0, y: 0 }, { x: 100, y: 0 }, revu.style, "10.00 m", true)!;
    expect(g.bounds.left).toBeLessThan(0);
    expect(g.bounds.right).toBeGreaterThan(100);
    expect(g.bounds.top).toBeLessThan(-12);
  });
});

describe("leaderFromPoint", () => {
  it("is the offset dimensionGeometry would draw the line at", () => {
    const start = { x: 0, y: 0 };
    const end = { x: 100, y: 0 };
    const g = dimensionGeometry(start, end, { ...DEFAULT_DIMENSION_STYLE, leader: 17 }, "x", true)!;
    close(leaderFromPoint(start, end, g.middle, true), 17);
    close(leaderFromPoint(start, end, { x: 50, y: 30 }, true), -30);
  });
});

describe("captionWidth", () => {
  it("measures Helvetica text", () => {
    close(captionWidth("7,835.30 mm", 12), 70.03, 1);
    expect(captionWidth("", 12)).toBe(0);
  });
});
