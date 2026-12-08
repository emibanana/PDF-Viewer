// Making an edit on a grainy scan look scanned: covers are rebuilt from the paper around the
// words instead of one flat colour, and typed ink gets the same noise. All noise is seeded, so
// redo and replay draw the same pixels.

import { luma } from "@editor/tools/pdfTextEditor/model/Color";
import { medianInPlace } from "@editor/tools/pdfTextEditor/util/median";
import type { RGBA } from "@editor/tools/pdfTextEditor/types";

interface Pixels {
  rgba: Uint8Array;
  width: number;
  height: number;
}

/** Paper grain, in luma levels, from which a flat cover shows as a patch. */
export const TEXTURE_MIN = 2.5;
/** Grain from which crisp typed glyphs stand out against the scanned ones. */
export const INK_GRAIN_MIN = 5;

const INK_CONTRAST = 40;
const HALO_PX = 2;

function random(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

const darknessOf = (img: Pixels, paper: RGBA, lightInk: boolean) => {
  const paperL = luma(paper.r, paper.g, paper.b);
  const sign = lightInk ? -1 : 1;
  return (i: number) =>
    (paperL - luma(img.rgba[i], img.rgba[i + 1], img.rgba[i + 2])) * sign;
};

/** Spread of the paper's tone as a standard deviation, from the median deviation so the soft edges of letters do not count. */
export function paperGrain(img: Pixels, paper: RGBA, lightInk = false): number {
  const darkness = darknessOf(img, paper, lightInk);
  const all = new Float64Array(img.rgba.length >> 2);
  let count = 0;
  for (let i = 0; i < img.rgba.length; i += 4) {
    const d = darkness(i);
    if (d <= INK_CONTRAST) all[count++] = d;
  }
  if (count === 0) return 0;
  const levels = all.subarray(0, count);
  const mid = medianInPlace(levels);
  for (let i = 0; i < count; i++) levels[i] = Math.abs(levels[i] - mid);
  return 1.4826 * medianInPlace(levels);
}

/** Replace the ink in a copied patch with pixels of the paper next to it. */
export function repaper(img: Pixels, paper: RGBA, lightInk = false): void {
  const { rgba, width, height } = img;
  const darkness = darknessOf(img, paper, lightInk);
  const threshold = Math.max(
    18,
    Math.min(INK_CONTRAST, 3 * paperGrain(img, paper, lightInk)),
  );
  const inked = new Uint8Array(width * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      if (darkness((y * width + x) * 4) <= threshold) continue;
      // The soft rim round a letter is ink too, or its ghost stays.
      for (let dy = -HALO_PX; dy <= HALO_PX; dy++)
        for (let dx = -HALO_PX; dx <= HALO_PX; dx++) {
          const xx = x + dx;
          const yy = y + dy;
          if (xx >= 0 && yy >= 0 && xx < width && yy < height)
            inked[yy * width + xx] = 1;
        }
    }
  const next = random(width * 7919 + height);
  const flat = [paper.r, paper.g, paper.b];
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const at = y * width + x;
      if (!inked[at]) continue;
      let from = -1;
      // Nearest paper first, so shading across the page carries through.
      for (let tries = 0; tries < 48 && from < 0; tries++) {
        const reach = 4 + tries * 2;
        const xx = x + Math.round((next() - 0.5) * 2 * reach);
        const yy = y + Math.round((next() - 0.5) * 2 * Math.min(reach, 12));
        if (xx < 0 || yy < 0 || xx >= width || yy >= height) continue;
        if (!inked[yy * width + xx]) from = yy * width + xx;
      }
      for (let c = 0; c < 3; c++)
        rgba[at * 4 + c] = from < 0 ? flat[c] : rgba[from * 4 + c];
    }
}

/** Give ink-only pixels (alpha is ink coverage) a scanner's noise of `grain` luma levels. */
export function grainInk(img: Pixels, grain: number): void {
  const { rgba } = img;
  const next = random(img.width * 104729 + img.height);
  for (let i = 0; i < rgba.length; i += 4) {
    // Three uniforms are near enough normal, with unit variance after the scale.
    const noise = (next() + next() + next() - 1.5) * 2 * grain;
    if (rgba[i + 3] === 0) continue;
    for (let c = 0; c < 3; c++)
      rgba[i + c] = Math.min(255, Math.max(0, rgba[i + c] + noise));
    rgba[i + 3] = Math.min(255, Math.max(0, rgba[i + 3] - noise * 3));
  }
}
