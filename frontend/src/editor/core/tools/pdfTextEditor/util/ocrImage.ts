// Getting the best reading out of a poor scan: clean the picture, find which way up it is and
// straighten it, then keep whichever attempt reads most like text. Pure pixel work; no PDF here.

import type {
  GrayImage,
  OcrReading,
  OcrWord,
} from "@editor/tools/pdfTextEditor/util/ocrEngine";

export type Recognise = (image: GrayImage) => Promise<OcrReading>;

export interface Point {
  x: number;
  y: number;
}

export interface BestReading {
  lines: OcrWord[][];
  /** Maps a point of the picture that was read back to the picture passed in. */
  toSource: (p: Point) => Point;
  /** Clockwise quarter turns applied to the source before reading. */
  turns: number;
}

const BLOCK = 32;
const SKEW_MIN_DEG = 1;

/** Divide out the paper's own tone, so shadows, yellowing and faint print read like black on white. */
export function cleanScan({ data, width, height }: GrayImage): GrayImage {
  const cols = Math.ceil(width / BLOCK);
  const rows = Math.ceil(height / BLOCK);
  const paper = new Float32Array(cols * rows);
  const histogram = new Uint32Array(256);
  for (let by = 0; by < rows; by++)
    for (let bx = 0; bx < cols; bx++) {
      histogram.fill(0);
      let count = 0;
      for (let y = by * BLOCK; y < Math.min(height, (by + 1) * BLOCK); y += 2)
        for (
          let x = bx * BLOCK;
          x < Math.min(width, (bx + 1) * BLOCK);
          x += 2
        ) {
          histogram[data[y * width + x]]++;
          count++;
        }
      let seen = 0;
      let level = 255;
      // The 90th percentile: paper, even in a block that is mostly ink.
      while (level > 0 && (seen += histogram[level]) < count * 0.1) level--;
      paper[by * cols + bx] = Math.max(48, level);
    }
  const at = (bx: number, by: number) =>
    paper[
      Math.min(rows - 1, Math.max(0, by)) * cols +
        Math.min(cols - 1, Math.max(0, bx))
    ];
  const out = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const gy = y / BLOCK - 0.5;
    const y0 = Math.floor(gy);
    const ty = gy - y0;
    for (let x = 0; x < width; x++) {
      const gx = x / BLOCK - 0.5;
      const x0 = Math.floor(gx);
      const tx = gx - x0;
      const level =
        at(x0, y0) * (1 - tx) * (1 - ty) +
        at(x0 + 1, y0) * tx * (1 - ty) +
        at(x0, y0 + 1) * (1 - tx) * ty +
        at(x0 + 1, y0 + 1) * tx * ty;
      const v = (data[y * width + x] * 255) / level;
      out[y * width + x] = v > 215 ? 255 : v;
    }
  }
  despeckle(out, width, height);
  return { data: out, width, height };
}

// A dark pixel with no dark neighbour is dust, never part of a letter at scan resolution.
function despeckle(data: Uint8Array, width: number, height: number): void {
  for (let y = 1; y < height - 1; y++)
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      if (data[i] >= 128) continue;
      if (
        data[i - 1] >= 128 &&
        data[i + 1] >= 128 &&
        data[i - width] >= 128 &&
        data[i + width] >= 128 &&
        data[i - width - 1] >= 128 &&
        data[i - width + 1] >= 128 &&
        data[i + width - 1] >= 128 &&
        data[i + width + 1] >= 128
      )
        data[i] = 255;
    }
}

export function quarterTurn(image: GrayImage, turns: number): GrayImage {
  let { data, width, height } = image;
  for (let t = 0; t < (turns & 3); t++) {
    const out = new Uint8Array(width * height);
    for (let y = 0; y < width; y++)
      for (let x = 0; x < height; x++)
        out[y * height + x] = data[(height - 1 - x) * width + y];
    data = out;
    [width, height] = [height, width];
  }
  return { data, width, height };
}

/** Where a point of `quarterTurn(image, turns)` lies in `image`. */
function unturn(p: Point, turns: number, image: GrayImage): Point {
  let { x, y } = p;
  for (let t = turns & 3; t > 0; t--) {
    const sourceHeight = (t - 1) % 2 === 0 ? image.height : image.width;
    [x, y] = [y, sourceHeight - x];
  }
  return { x, y };
}

const aboutCentre = (p: Point, rad: number, image: GrayImage): Point => {
  const cx = image.width / 2;
  const cy = image.height / 2;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    x: cx + (p.x - cx) * cos - (p.y - cy) * sin,
    y: cy + (p.x - cx) * sin + (p.y - cy) * cos,
  };
};

/** The picture with text turned `degrees` clockwise set level again. */
function straighten(image: GrayImage, degrees: number): GrayImage {
  const { data, width, height } = image;
  const rad = (degrees * Math.PI) / 180;
  const out = new Uint8Array(width * height).fill(255);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const p = aboutCentre({ x, y }, rad, image);
      const x0 = Math.floor(p.x);
      const y0 = Math.floor(p.y);
      if (x0 < 0 || y0 < 0 || x0 >= width - 1 || y0 >= height - 1) continue;
      const tx = p.x - x0;
      const ty = p.y - y0;
      const i = y0 * width + x0;
      out[y * width + x] =
        data[i] * (1 - tx) * (1 - ty) +
        data[i + 1] * tx * (1 - ty) +
        data[i + width] * (1 - tx) * ty +
        data[i + width + 1] * tx * ty;
    }
  return { data: out, width, height };
}

// Letters in one case pattern, or a number, with ordinary punctuation only around them.
const WORD =
  /^[("'“‘€$£#]*(?:(?:\p{Lu}?[\p{Ll}\p{M}]+|[\p{Lu}\p{M}]+|[\p{Lo}\p{Lm}\p{M}]+)(?:['’.@/-](?:\p{L}|\p{M})+)*|[\d.,:/-]*\d[\p{Lu}\d.,:/-]*)[)"'”’.,;:!?%]*$/u;
// Upside-down Latin reads as vowel-poor letter strings, so those do not count either.
const NO_VOWEL = /^[^aeiouyAEIOUY\d\P{Script=Latin}]{4,}$/u;
// Sideways print reads as a scatter of lone letters, so only "a" and "I" count on their own.
const STRAY = /^\P{L}*(?![aAI])\p{Script=Latin}\P{L}*$/u;

// Windows OCR reports no confidence, so a reading is judged by how much of it looks like words and numbers.
export function plausibility(reading: OcrReading): {
  score: number;
  share: number;
} {
  let good = 0;
  let total = 0;
  for (const { text } of reading.lines.flat()) {
    total += text.length;
    if (WORD.test(text) && !NO_VOWEL.test(text) && !STRAY.test(text))
      good += text.length;
  }
  return {
    score: good - (total - good) / 2,
    share: total ? good / total : 0,
  };
}

// Only decides whether to try harder; the highest score still wins.
const weak = (reading: OcrReading) => {
  const { score, share } = plausibility(reading);
  return score < 12 || share < 0.85;
};

/**
 * Read `source`, trying the cleaned picture, then other ways up when the first
 * reads poorly (`firstTurns` is how the page is shown), then a straightened copy.
 */
export async function readScan(
  source: GrayImage,
  recognise: Recognise,
  firstTurns = 0,
): Promise<BestReading> {
  const cleaned = cleanScan(source);
  const attempt = async (turns: number) => {
    const readings = [];
    for (const picture of [source, cleaned]) {
      const image = quarterTurn(picture, turns);
      readings.push({ image, turns, reading: await recognise(image) });
    }
    return readings;
  };
  const rank = (r: { reading: OcrReading }) => plausibility(r.reading).score;
  const better = <T extends { reading: OcrReading }>(a: T, b: T) =>
    rank(b) > rank(a) ? b : a;
  let best = (await attempt(firstTurns)).reduce(better);
  if (weak(best.reading))
    for (const extra of [2, 1, 3]) {
      best = (await attempt((firstTurns + extra) & 3)).reduce(better, best);
      if (!weak(best.reading)) break;
    }

  let skew = 0;
  if (Math.abs(best.reading.angle) >= SKEW_MIN_DEG) {
    const image = straighten(best.image, best.reading.angle);
    const reading = await recognise(image);
    if (rank({ reading }) >= rank(best) * 0.9) {
      skew = best.reading.angle;
      best = { ...best, reading };
    }
  }

  const { turns, reading } = best;
  const turned = best.image;
  // A skew left unfixed still has boxes in the straightened frame.
  const rad = ((skew || best.reading.angle) * Math.PI) / 180;
  return {
    lines: reading.lines,
    turns,
    toSource: (p) => unturn(aboutCentre(p, rad, turned), turns, source),
  };
}
