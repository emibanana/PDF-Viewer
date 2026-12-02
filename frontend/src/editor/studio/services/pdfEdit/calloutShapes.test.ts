import { describe, expect, it } from "vitest";
import { PDFDocument, PDFName, PDFString } from "@cantoo/pdf-lib";
import { ensureUniqueAnnotationNames } from "./annotationNames";
import { readFlatCallouts } from "./calloutShapes";
import type { CalloutShape } from "../markups/calloutShapes";

const STREAM = [
  "1 1 1 rg 0 0.75 0 RG 1.2 w 330 60 m 330 200.6 l 364.1 200.6 l 364.1 60 l h B",
  "0 0.75 0 RG 256 346 m 330 197.6 l S",
  "BT /Helv 7.5 Tf 0 g 0 1 -1 0 340.2 63 Tm (N22 UNDER SLAB) Tj ET",
].join(" ");

async function calloutPdf(extra: Record<string, unknown> = {}, content = STREAM): Promise<ArrayBuffer> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([1190, 1684]);
  const font = doc.context.register(doc.context.obj({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica-Bold" }));
  const form = doc.context.stream(content, {
    Type: "XObject",
    Subtype: "Form",
    BBox: [253, 57, 367.1, 349],
    Matrix: [1, 0, 0, 1, 0, 0],
    Resources: { Font: { Helv: font } },
  });
  const annot = doc.context.register(
    doc.context.obj({
      Type: "Annot",
      Subtype: "FreeText",
      NM: PDFString.of("callout-1"),
      Rect: [253, 57, 367.1, 349],
      CL: [256, 346, 330, 197.6],
      AP: { N: doc.context.register(form) },
      ...extra,
    }),
  );
  page.node.set(PDFName.of("Annots"), doc.context.obj([annot]));
  const saved = await doc.save();
  return saved.buffer.slice(saved.byteOffset, saved.byteOffset + saved.byteLength) as ArrayBuffer;
}

async function read(bytes: ArrayBuffer) {
  return readFlatCallouts(await PDFDocument.load(bytes));
}

describe("readFlatCallouts", () => {
  it("reads the appearance of a callout with a leader and no differences, in the annotation space", async () => {
    const shapes = await read(await calloutPdf());
    const shape = shapes.get("callout-1");
    expect(shape).toBeDefined();
    const [box, leader, text] = shape!.items;
    expect(box).toMatchObject({ kind: "path", fill: "#ffffff", stroke: "#00bf00" });
    // /Rect is [253 57 367.1 349]: x is measured from 253, y down from 349.
    expect((box as { d: string }).d).toBe("M 77 289 L 77 148.4 L 111.1 148.4 L 111.1 289 Z");
    expect((leader as { d: string }).d).toBe("M 3 3 L 77 151.4");
    expect(text).toMatchObject({ kind: "text", text: "N22 UNDER SLAB", size: 7.5, font: "Helv" });
    expect(shape!.fonts.Helv).toEqual({ family: "Helvetica, Arial, sans-serif", bold: true, italic: false });
  });

  it("fits the appearance box to the rectangle when they differ", async () => {
    const bytes = await calloutPdf({ Rect: [353, 57, 581.2, 349] });
    const shape = (await read(bytes)).get("callout-1")!;
    const [box] = shape.items;
    expect((box as { d: string }).d).toBe("M 154 289 L 154 148.4 L 222.2 148.4 L 222.2 289 Z");
  });

  it("leaves out callouts with differences, without a leader, or with no appearance", async () => {
    expect((await read(await calloutPdf({ RD: [2, 2, 2, 2] }))).size).toBe(0);
    expect((await read(await calloutPdf({ CL: undefined }))).size).toBe(0);
    expect((await read(await calloutPdf({ AP: undefined }))).size).toBe(0);
    expect((await read(await calloutPdf({ NM: undefined }))).size).toBe(0);
  });

  it("treats all-zero differences as none", async () => {
    expect((await read(await calloutPdf({ RD: [0, 0, 0, 0] }))).size).toBe(1);
  });
});

describe("ensureUniqueAnnotationNames", () => {
  it("hands the callouts it found to the caller in the same parse", async () => {
    const bytes = await calloutPdf();
    let found: ReadonlyMap<string, CalloutShape> | undefined;
    const result = await ensureUniqueAnnotationNames(bytes, (extras) => (found = extras.callouts));
    expect(result).toBe(bytes);
    expect(found?.has("callout-1")).toBe(true);
  });
});
