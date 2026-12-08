import { describe, expect, it } from "vitest";
import { boxBlur } from "@editor/tools/pdfTextEditor/util/boxBlur";
import { median, medianInPlace } from "@editor/tools/pdfTextEditor/util/median";

function direct(
  src: Float32Array,
  width: number,
  height: number,
  radius: number,
): Float32Array {
  let data = src;
  for (const [dx, dy] of [
    [1, 0],
    [0, 1],
  ]) {
    const out = data.slice();
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        let sum = 0;
        let n = 0;
        for (let k = -radius; k <= radius; k++) {
          const xx = x + k * dx;
          const yy = y + k * dy;
          if (xx < 0 || yy < 0 || xx >= width || yy >= height) continue;
          sum += data[yy * width + xx];
          n++;
        }
        out[y * width + x] = sum / n;
      }
    data = out;
  }
  return data;
}

const noise = (n: number) =>
  Array.from({ length: n }, (_, i) => ((i * 7919 + 13) % 997) / 3.7);

describe("boxBlur", () => {
  it.each([0, 1, 3, 20])("averages the window at radius %i", (radius) => {
    const src = Float32Array.from(noise(13 * 9));
    expect(boxBlur(src, 13, 9, radius)).toEqual(direct(src, 13, 9, radius));
  });

  it("blurs only the asked channels of each pixel", () => {
    const rgba = Uint8Array.from([0, 0, 0, 7, 90, 60, 30, 9]);
    expect([...boxBlur(rgba, 2, 1, 1, 3, 4)]).toEqual([
      45, 30, 15, 7, 45, 30, 15, 9,
    ]);
  });
});

describe("medianInPlace", () => {
  it.each([1, 2, 9, 500, 501])("matches median over %i values", (n) => {
    const values = noise(n).map((v) => Math.round(v) % 40);
    expect(medianInPlace(Float64Array.from(values))).toBe(median(values));
  });
});
