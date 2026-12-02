import type { OverlayMode } from "@editor/services/overlay/overlayStore";

export type Rgb = readonly [number, number, number];

export interface CompositeOptions {
  mode: OverlayMode;
  /** Ink colours of the old and the new layer in `perFile` mode. */
  oldColour: Rgb;
  newColour: Rgb;
  /** How strongly each layer is drawn, 0 to 1. */
  oldWeight: number;
  newWeight: number;
}

export const REMOVED_COLOUR: Rgb = [224, 49, 49];
export const ADDED_COLOUR: Rgb = [47, 158, 68];
/** How dark ink both documents share is drawn in `changes` mode, as a share of black. */
const UNCHANGED_STRENGTH = 0.3;
/**
 * Differences fainter than this are dropped in `changes` mode: anti-aliasing of the same line
 * rendered at a slightly different position leaves a faint fringe that is not a change.
 */
const CHANGE_NOISE = 0.12;

/** Darkness of a pixel, 0 for white paper to 1 for black ink (Rec. 601 luma). */
function inkAt(pixels: Uint8ClampedArray, offset: number): number {
  const luma = 0.299 * pixels[offset] + 0.587 * pixels[offset + 1] + 0.114 * pixels[offset + 2];
  const alpha = pixels[offset + 3] / 255;
  return alpha * (1 - luma / 255);
}

export function parseHexColour(hex: string): Rgb {
  const value = Number.parseInt(hex.replace("#", ""), 16);
  return Number.isFinite(value) ? [(value >> 16) & 255, (value >> 8) & 255, value & 255] : [0, 0, 0];
}

/**
 * Composites two same-sized RGBA bitmaps of rendered pages into `out` (also RGBA, same length).
 * Each page is reduced to ink and laid on white paper like a filter: a tint absorbs the
 * channels its colour lacks, so red and blue ink over each other read black, as on a light table.
 *
 * `perFile`: each layer's ink in its own colour. `changes`: ink only in the old page is
 * {@link REMOVED_COLOUR}, ink only in the new page is {@link ADDED_COLOUR}, ink in both is faint grey.
 */
export function compositeOverlay(
  oldPixels: Uint8ClampedArray,
  newPixels: Uint8ClampedArray,
  out: Uint8ClampedArray,
  options: CompositeOptions,
): void {
  const { mode, oldWeight, newWeight } = options;
  const [oldColour, newColour] =
    mode === "perFile" ? [options.oldColour, options.newColour] : [REMOVED_COLOUR, ADDED_COLOUR];
  const oldAbsorb = oldColour.map((channel) => 1 - channel / 255);
  const newAbsorb = newColour.map((channel) => 1 - channel / 255);
  const length = Math.min(oldPixels.length, newPixels.length, out.length);

  for (let offset = 0; offset < length; offset += 4) {
    const oldInk = inkAt(oldPixels, offset);
    const newInk = inkAt(newPixels, offset);
    let oldAmount: number;
    let newAmount: number;
    let grey = 1;
    if (mode === "perFile") {
      oldAmount = oldInk * oldWeight;
      newAmount = newInk * newWeight;
    } else {
      const removed = oldInk - newInk;
      const added = newInk - oldInk;
      oldAmount = removed > CHANGE_NOISE ? removed * oldWeight : 0;
      newAmount = added > CHANGE_NOISE ? added * newWeight : 0;
      grey = 1 - Math.min(oldInk, newInk) * UNCHANGED_STRENGTH;
    }
    for (let channel = 0; channel < 3; channel++) {
      out[offset + channel] =
        255 * grey * (1 - oldAmount * oldAbsorb[channel]) * (1 - newAmount * newAbsorb[channel]);
    }
    out[offset + 3] = 255;
  }
}
