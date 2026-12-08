import { describe, expect, it } from "vitest";
import {
  grainInk,
  paperGrain,
  repaper,
} from "@editor/tools/pdfTextEditor/commands/scanGrain";

const PAPER = { r: 230, g: 228, b: 220, a: 255 };

// 60x30 of noisy paper with a black bar across the middle.
function patch(noise: number) {
  const width = 60;
  const height = 30;
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const jitter = (((x * 31 + y * 17) % 7) - 3) * noise;
      const ink = y > 11 && y < 18 && x > 9 && x < 50;
      const v = ink ? 20 : 228 + jitter;
      rgba.set([v, v, v, 255], (y * width + x) * 4);
    }
  return { rgba, width, height };
}

const darkest = (p: { rgba: Uint8Array }) =>
  p.rgba.reduce((low, v, i) => (i % 4 === 0 && v < low ? v : low), 255);

describe("scan grain", () => {
  it("tells clean paper from grainy paper", () => {
    expect(paperGrain(patch(0), PAPER)).toBeLessThan(1);
    expect(paperGrain(patch(4), PAPER)).toBeGreaterThan(5);
  });

  it("covers ink with paper that keeps the grain, the same way every time", () => {
    const first = patch(4);
    repaper(first, PAPER);
    expect(darkest(first)).toBeGreaterThan(200);
    expect(paperGrain(first, PAPER)).toBeGreaterThan(5);
    const again = patch(4);
    repaper(again, PAPER);
    expect(again.rgba).toEqual(first.rgba);
  });

  it("roughens ink and leaves clear pixels clear", () => {
    const ink = { rgba: new Uint8Array(400 * 4), width: 20, height: 20 };
    for (let i = 0; i < 200; i++) ink.rgba.set([40, 40, 40, 200], i * 4);
    grainInk(ink, 8);
    expect(
      new Set(ink.rgba.filter((_, i) => i < 800 && i % 4 === 0)).size,
    ).toBeGreaterThan(4);
    expect(ink.rgba.subarray(800).every((v) => v === 0)).toBe(true);
  });
});
