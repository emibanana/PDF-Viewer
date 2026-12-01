import { describe, expect, it } from "vitest";
import { anchorAt, calibrateLayout, isEcho, scrollTopFor, type PageBox } from "./scrollAnchor";

const main: PageBox[] = [
  { index: 0, top: 0, height: 1000 },
  { index: 1, top: 1020, height: 1000 },
  { index: 2, top: 2040, height: 1000 },
];

const other: PageBox[] = [
  { index: 0, top: 0, height: 500 },
  { index: 1, top: 510, height: 500 },
];

describe("anchorAt", () => {
  it("finds the page at the top edge and the fraction down it", () => {
    expect(anchorAt(main, 1270)).toEqual({ index: 1, fraction: 0.25 });
  });

  it("treats a gap as the end of the page above", () => {
    expect(anchorAt(main, 1010)).toEqual({ index: 0, fraction: 1 });
  });

  it("keeps the pixels left above the first page and has nothing for an empty list", () => {
    expect(anchorAt(main, -50)).toEqual({ index: 0, fraction: 0, lead: -50 });
    expect(anchorAt(main, 0)).toEqual({ index: 0, fraction: 0 });
    expect(anchorAt([], 10)).toBeNull();
  });
});

describe("scrollTopFor", () => {
  it("lands the same page and fraction in a document of another size", () => {
    const anchor = anchorAt(main, 1270);
    expect(anchor && scrollTopFor(other, anchor)).toBe(510 + 0.25 * 500);
  });

  it("lands on the last page when the other document is shorter", () => {
    expect(scrollTopFor(other, { index: 2, fraction: 0.5 })).toBe(510 + 250);
  });

  it("keeps the margin above the first page level across documents", () => {
    const inset = (boxes: PageBox[]) => boxes.map((box) => ({ ...box, top: box.top + 56 }));
    const anchor = anchorAt(inset(main), 0);
    expect(anchor && scrollTopFor(inset(other), anchor)).toBe(0);
  });

  it("round-trips within one document", () => {
    const anchor = anchorAt(main, 2500);
    expect(anchor && scrollTopFor(main, anchor)).toBeCloseTo(2500);
  });
});

describe("calibrateLayout", () => {
  it("scales and shifts the whole layout from one measured page", () => {
    const layout: PageBox[] = [
      { index: 0, top: 0, height: 800 },
      { index: 1, top: 816, height: 800 },
      { index: 2, top: 1632, height: 800 },
    ];
    const result = calibrateLayout(layout, { index: 1, top: 683, height: 600 });
    expect(result?.map((box) => box.top)).toEqual([683 - 612, 683, 683 + 612]);
    expect(result?.map((box) => box.height)).toEqual([600, 600, 600]);
  });

  it("gives nothing when the measured page is not in the layout", () => {
    expect(calibrateLayout(main, { index: 9, top: 0, height: 10 })).toBeNull();
  });
});

describe("isEcho", () => {
  it("recognises the position a programmatic scroll just set", () => {
    expect(isEcho(300.8, 300)).toBe(true);
    expect(isEcho(310, 300)).toBe(false);
    expect(isEcho(300, null)).toBe(false);
  });
});
