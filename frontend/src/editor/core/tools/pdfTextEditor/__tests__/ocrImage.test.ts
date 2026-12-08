import { describe, expect, it } from "vitest";
import {
  cleanScan,
  plausibility,
  quarterTurn,
  readScan,
} from "@editor/tools/pdfTextEditor/util/ocrImage";
import { placeWords } from "@editor/tools/pdfTextEditor/util/ocrPage";
import type {
  GrayImage,
  OcrReading,
} from "@editor/tools/pdfTextEditor/util/ocrEngine";

const reading = (text: string, angle = 0): OcrReading => ({
  angle,
  lines: [
    text.split(" ").map((word, i) => ({
      text: word,
      x: 10 + i * 40,
      y: 20,
      width: 30,
      height: 10,
    })),
  ],
});

const GOOD = "This agreement is made between the supplier";
const UPSIDE_DOWN = "•tpuoul .IOP.IO swou1Ked PAI!S sKep mep";

// A dark pixel marks the top-left corner, so a fake engine can tell which way up it was given.
function marked(width: number, height: number): GrayImage {
  const data = new Uint8Array(width * height).fill(255);
  data.fill(0, 0, 3);
  data.fill(0, width, width + 3);
  return { data, width, height };
}

describe("reading a poor scan", () => {
  it("scores real words above upside-down garbage", () => {
    expect(plausibility(reading(GOOD)).share).toBe(1);
    expect(plausibility(reading(UPSIDE_DOWN)).share).toBeLessThan(0.5);
  });

  it("does not take the lone letters of sideways print for words", () => {
    expect(plausibility(reading("o o Q) a) co o Z o")).score).toBeLessThan(12);
    expect(plausibility(reading("a I 7 of the")).share).toBe(1);
  });

  it("turns an upside-down page and maps words back onto it", async () => {
    const page = quarterTurn(marked(200, 100), 2);
    const best = await readScan(page, async (image) =>
      reading(image.data[0] === 0 ? GOOD : UPSIDE_DOWN),
    );
    expect(best.turns).toBe(2);
    expect(best.toSource({ x: 10, y: 20 })).toEqual({ x: 190, y: 80 });
  });

  it("whitens shaded paper and drops dust", () => {
    const image = {
      data: new Uint8Array(64 * 64).fill(150),
      width: 64,
      height: 64,
    };
    image.data[64 * 10 + 10] = 0;
    image.data.fill(20, 64 * 30, 64 * 34);
    const cleaned = cleanScan(image).data;
    expect(cleaned[0]).toBe(255);
    expect(cleaned[64 * 10 + 10]).toBe(255);
    expect(cleaned[64 * 31 + 10]).toBeLessThan(60);
  });

  it("places words on the baseline in page points", async () => {
    const best = await readScan(marked(400, 200), async () => reading(GOOD));
    const [first] = placeWords(
      best,
      { x: 0, y: 0, width: 200, height: 100 },
      2,
    );
    expect(first.text).toBe("This ");
    expect(first.x).toBeCloseTo(5);
    expect(first.y).toBeCloseTo(85);
    expect(first.length).toBeCloseTo(15);
  });
});
