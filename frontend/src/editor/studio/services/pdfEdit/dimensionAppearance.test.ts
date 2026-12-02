import { describe, expect, it } from "vitest";
import { PDFArray, PDFBool, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFString } from "@cantoo/pdf-lib";
import { ensureMeasureDictionaries } from "./measureDictionaries";

/** The "7,835.30 mm" Length Revu saved in a takeoff sheet. */
const REVU_POINTS = [946.8606, 1330.94202, 946.8606, 1465.552];

async function lengthPdf(markup: Record<string, unknown>, extra: Record<string, unknown> = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([1190, 1684]);
  const annot = doc.context.register(
    doc.context.obj({
      Type: "Annot",
      Subtype: "Line",
      Rect: [900, 1300, 980, 1480],
      L: REVU_POINTS,
      C: [1, 0, 0],
      BS: { Type: "Border", S: "S", W: 1 },
      Contents: PDFString.of("7,835.30 mm"),
      EPDFCustom: PDFString.of(JSON.stringify({ markup: { v: 1, kind: "length", ...markup } })),
      ...extra,
    }),
  );
  page.node.set(PDFName.of("Annots"), doc.context.obj([annot]));
  return doc.save();
}

async function savedAnnot(bytes: Uint8Array): Promise<PDFDict> {
  const doc = await PDFDocument.load(bytes);
  return doc.getPage(0).node.lookup(PDFName.of("Annots"), PDFArray).lookup(0, PDFDict);
}

function appearanceOf(annot: PDFDict): { stream: string; dict: PDFDict } {
  const form = annot.lookup(PDFName.of("AP"), PDFDict).lookup(PDFName.of("N"));
  const stream = form as PDFRawStream;
  return { stream: new TextDecoder("latin1").decode(stream.getContents()), dict: stream.dict };
}

const numbersOf = (array: PDFArray) => array.asArray().map((entry) => (entry as PDFNumber).asNumber());

describe("a saved Length", () => {
  it("carries the leader keys and an appearance laid out as Revu lays out its own", async () => {
    const saved = await ensureMeasureDictionaries(await lengthPdf({ leader: 10, extension: 2, caption: "inline", measured: "7,835.30 mm" }), new Map());
    const annot = await savedAnnot(saved);

    expect((annot.lookup(PDFName.of("LL")) as PDFNumber).asNumber()).toBe(10);
    expect((annot.lookup(PDFName.of("LLE")) as PDFNumber).asNumber()).toBe(2);
    expect(annot.lookup(PDFName.of("Cap"))).toBe(PDFBool.True);
    expect(annot.lookup(PDFName.of("CP"))).toBeUndefined();
    expect(annot.lookup(PDFName.of("IT"))).toBe(PDFName.of("LineDimension"));

    const rect = numbersOf(annot.lookup(PDFName.of("Rect"), PDFArray));
    expect(rect[0]).toBeLessThan(932.36);
    expect(rect[2]).toBeGreaterThan(946.86);
    const { stream, dict } = appearanceOf(annot);
    expect(numbersOf(dict.lookup(PDFName.of("BBox"), PDFArray))).toEqual(rect);

    expect(stream).toContain("936.8606 1331.942 m 936.8606 1361.231 l S");
    expect(stream).toContain("936.8606 1435.263 m 936.8606 1464.552 l S");
    expect(stream).toContain("946.8606 1330.942 m 934.8606 1330.942 l S");
    expect(stream).toContain("(7,835.30 mm) Tj");
    expect(stream).toContain("0 1 -1 0 942.8606 1363.231 cm");
    expect(stream.match(/ b /g)).toHaveLength(2);
    expect(stream.startsWith("1 0 0 RG 1 0 0 rg 1 w")).toBe(true);
    expect(dict.lookup(PDFName.of("Resources"), PDFDict).lookup(PDFName.of("Font"), PDFDict).has(PDFName.of("Helv"))).toBe(true);
  });

  it("turns the caption to read upright on a page the file rotates, as Revu does", async () => {
    const reversed = { L: [946.8606, 1465.552, 946.8606, 1330.94202] };
    const upright = async (rotation: number) => {
      const doc = await PDFDocument.load(await lengthPdf({ measured: "7,835.30 mm" }, reversed));
      doc.getPage(0).setRotation({ type: "degrees" as never, angle: rotation });
      const saved = await ensureMeasureDictionaries(await doc.save(), new Map());
      return appearanceOf(await savedAnnot(saved)).stream;
    };
    expect(await upright(90)).toContain("0 1 -1 0 ");
    expect(await upright(270)).toContain("0 -1 1 0 ");
  });

  it("writes a top caption as /CP /Top and one line piece", async () => {
    const saved = await ensureMeasureDictionaries(await lengthPdf({ caption: "top", measured: "7,835.30 mm" }), new Map());
    const annot = await savedAnnot(saved);
    expect(annot.lookup(PDFName.of("CP"))).toBe(PDFName.of("Top"));
    const { stream } = appearanceOf(annot);
    expect(stream).toContain("936.8606 1331.942 m 936.8606 1464.552 l S");
  });

  it("leaves the caption out when told none, and escapes what the text needs", async () => {
    const none = await savedAnnot(await ensureMeasureDictionaries(await lengthPdf({ caption: "none" }), new Map()));
    expect(none.lookup(PDFName.of("Cap"))).toBe(PDFBool.False);
    expect(appearanceOf(none).stream).not.toContain("Tj");

    const squared = await savedAnnot(await ensureMeasureDictionaries(await lengthPdf({ measured: "3 m (a)" }), new Map()));
    expect(appearanceOf(squared).stream).toContain("(3 m \\(a\\)) Tj");
    const degrees = await savedAnnot(await ensureMeasureDictionaries(await lengthPdf({ measured: "12° ²" }), new Map()));
    expect(appearanceOf(degrees).stream).toContain("(12\\260 \\262) Tj");
  });

  it("falls back to /Contents for the caption of a Length saved before the value was kept", async () => {
    const saved = await ensureMeasureDictionaries(await lengthPdf({}), new Map());
    expect(appearanceOf(await savedAnnot(saved)).stream).toContain("(7,835.30 mm) Tj");
  });

  it("leaves a Line without points alone", async () => {
    const bytes = await lengthPdf({}, { L: undefined });
    const annot = await savedAnnot(await ensureMeasureDictionaries(bytes, new Map()));
    expect(annot.lookup(PDFName.of("AP"))).toBeUndefined();
  });
});
