/** Separable box blur of the first `channels` of every `stride`-wide pixel into a copy, `radius` pixels each way; other channels keep their values. */
export function boxBlur<T extends Float32Array | Uint8Array>(
  src: T,
  width: number,
  height: number,
  radius: number,
  channels = 1,
  stride = channels,
): T {
  const rows = src.slice() as T;
  for (let y = 0; y < height; y++)
    for (let c = 0; c < channels; c++)
      slide(src, rows, y * width * stride + c, stride, width, radius);
  const out = rows.slice() as T;
  for (let x = 0; x < width; x++)
    for (let c = 0; c < channels; c++)
      slide(rows, out, x * stride + c, width * stride, height, radius);
  return out;
}

// A running sum, so the cost does not grow with the radius: font fitting blurs thousands of slices.
function slide(
  src: Float32Array | Uint8Array,
  out: Float32Array | Uint8Array,
  start: number,
  step: number,
  length: number,
  radius: number,
): void {
  let sum = 0;
  let n = 0;
  for (let k = 0; k < Math.min(radius, length); k++, n++)
    sum += src[start + k * step];
  for (let i = 0; i < length; i++) {
    if (i + radius < length) {
      sum += src[start + (i + radius) * step];
      n++;
    }
    if (i - radius - 1 >= 0) {
      sum -= src[start + (i - radius - 1) * step];
      n--;
    }
    out[start + i * step] = sum / n;
  }
}
