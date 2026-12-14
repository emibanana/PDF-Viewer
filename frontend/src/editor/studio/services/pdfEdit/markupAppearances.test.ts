import { describe, expect, it } from "vitest";
import {
  decodePDFRawStream,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFString,
} from "@cantoo/pdf-lib";
import { ensureFillOpacityAppearances } from "./fillOpacityAppearance";
import { ensureFreeTextAppearances } from "./freeTextAppearance";

const K = PDFName.of;

async function withAnnot(entries: Record<string, unknown>): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const annot = doc.context.obj({ Type: "Annot", ...entries } as never);
  doc.addPage([400, 400]).node.set(K("Annots"), doc.context.obj([doc.context.register(annot)]));
  return doc.save();
}

async function saved(bytes: Uint8Array) {
  const annot = (await PDFDocument.load(bytes)).getPage(0).node.Annots()!.lookup(0, PDFDict);
  const form = annot.lookup(K("AP"), PDFDict).lookup(K("N"), PDFRawStream);
  return { annot, form, content: new TextDecoder("latin1").decode(decodePDFRawStream(form).decode()) };
}

describe("a callout edited here", () => {
  it("is saved with its leader, arrow and text turned as it was drawn", async () => {
    const bytes = await withAnnot({
      Subtype: "FreeText",
      IT: "FreeTextCallout",
      Rect: [20, 20, 220, 90],
      RD: [50, 0, 0, 0],
      CL: [20, 20, 50, 55, 70, 55],
      LE: "OpenArrow",
      C: [],
      BS: { W: 1 },
      DA: PDFString.of("1 0 0 rg /Helv 12 Tf"),
      Contents: PDFString.of("Check this corner"),
      EPDFCustom: PDFString.of(JSON.stringify({ textBox: { turn: 90, colour: "#0000ff", size: 14, margin: 1 } })),
    });

    const { annot, content } = await saved(await ensureFreeTextAppearances(bytes));

    expect(annot.lookup(K("Rotate"), PDFNumber).asNumber()).toBe(90);
    expect(annot.lookup(K("DA"), PDFString).decodeText()).toContain("14 Tf");
    expect(content).toContain("Tj");
    // The leader runs from the arrow tip, which is the box's own corner.
    expect(content).toMatch(/\b0 0 m\b/);
  });
});

describe("a shape with its own fill opacity", () => {
  it("is saved filled more faintly than it is outlined", async () => {
    const bytes = await withAnnot({
      Subtype: "Square",
      Rect: [0, 0, 100, 50],
      C: [1, 0, 0],
      IC: [0, 0, 1],
      CA: 0.8,
      EPDFCustom: PDFString.of(JSON.stringify({ fillOpacity: 0.5 })),
    });

    const { annot, form, content } = await saved(await ensureFillOpacityAppearances(bytes));

    const state = form.dict.lookup(K("Resources"), PDFDict).lookup(K("ExtGState"), PDFDict).lookup(K("GS"), PDFDict);
    expect(state.lookup(K("ca"), PDFNumber).asNumber()).toBeCloseTo(0.4);
    expect(state.lookup(K("CA"), PDFNumber).asNumber()).toBeCloseTo(0.8);
    expect(annot.lookup(K("FillOpacity"), PDFNumber).asNumber()).toBe(0.5);
    expect(content).toContain("B");
  });

  it("leaves a file with none untouched", async () => {
    const bytes = await withAnnot({ Subtype: "Square", Rect: [0, 0, 10, 10] });
    expect(await ensureFillOpacityAppearances(bytes)).toBe(bytes);
  });
});
