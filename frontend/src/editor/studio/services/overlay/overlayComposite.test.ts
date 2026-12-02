import { describe, expect, it } from "vitest";
import { ADDED_COLOUR, REMOVED_COLOUR, compositeOverlay, parseHexColour, type CompositeOptions } from "./overlayComposite";

const WHITE = [255, 255, 255, 255];
const BLACK = [0, 0, 0, 255];

/** Four pixels: neither page inked, only old, only new, both. */
const OLD = new Uint8ClampedArray([...WHITE, ...BLACK, ...WHITE, ...BLACK]);
const NEW = new Uint8ClampedArray([...WHITE, ...WHITE, ...BLACK, ...BLACK]);

const PER_FILE: CompositeOptions = {
  mode: "perFile",
  oldColour: [255, 0, 0],
  newColour: [0, 0, 255],
  oldWeight: 1,
  newWeight: 1,
};
const CHANGES: CompositeOptions = { ...PER_FILE, mode: "changes" };

function run(options: CompositeOptions, oldPixels = OLD, newPixels = NEW): number[][] {
  const out = new Uint8ClampedArray(oldPixels.length);
  compositeOverlay(oldPixels, newPixels, out, options);
  return [0, 1, 2, 3].map((pixel) => [...out.slice(pixel * 4, pixel * 4 + 4)]);
}

describe("compositeOverlay, colour per file", () => {
  it("leaves paper white and tints each document's ink its own colour", () => {
    const [paper, oldOnly, newOnly, both] = run(PER_FILE);
    expect(paper).toEqual(WHITE);
    expect(oldOnly).toEqual([255, 0, 0, 255]);
    expect(newOnly).toEqual([0, 0, 255, 255]);
    expect(both).toEqual(BLACK);
  });

  it("fades a layer by its weight", () => {
    const [, oldOnly, newOnly] = run({ ...PER_FILE, oldWeight: 0, newWeight: 0.5 });
    expect(oldOnly).toEqual(WHITE);
    expect(newOnly[0]).toBeCloseTo(128, -1);
    expect(newOnly[2]).toBe(255);
  });
});

describe("compositeOverlay, changes only", () => {
  it("colours removed ink red, added ink green and shared ink faint grey", () => {
    const [paper, removed, added, same] = run(CHANGES);
    expect(paper).toEqual(WHITE);
    expect(removed).toEqual([...REMOVED_COLOUR, 255]);
    expect(added).toEqual([...ADDED_COLOUR, 255]);
    expect(same[0]).toBe(same[1]);
    expect(same[1]).toBe(same[2]);
    expect(same[0]).toBeGreaterThan(150);
    expect(same[0]).toBeLessThan(255);
  });

  it("ignores the faint fringe of the same line drawn a little lighter", () => {
    const grey = 240;
    const lighter = new Uint8ClampedArray([...WHITE, grey, grey, grey, 255, ...WHITE, ...WHITE]);
    const blank = new Uint8ClampedArray(16).fill(255);
    const [, fringe] = run(CHANGES, lighter, blank);
    expect(fringe).toEqual(WHITE);
  });
});

describe("parseHexColour", () => {
  it("reads #rrggbb", () => {
    expect(parseHexColour("#1c7ed6")).toEqual([0x1c, 0x7e, 0xd6]);
  });
});
