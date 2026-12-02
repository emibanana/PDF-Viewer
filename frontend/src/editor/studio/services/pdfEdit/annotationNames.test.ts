import { describe, expect, it, vi } from "vitest";
import { PDFDict, PDFDocument, PDFName, PDFString } from "@cantoo/pdf-lib";
import { ensureUniqueAnnotationNames } from "./annotationNames";

async function makePdf(namesPerPage: Array<Array<string | null>>): Promise<ArrayBuffer> {
  const doc = await PDFDocument.create();
  for (const names of namesPerPage) {
    const page = doc.addPage([300, 400]);
    const refs = names.map((name) =>
      doc.context.register(
        doc.context.obj({
          Type: "Annot",
          Subtype: "Square",
          Rect: [10, 10, 100, 100],
          ...(name ? { NM: PDFString.of(name) } : {}),
        }),
      ),
    );
    page.node.set(PDFName.of("Annots"), doc.context.obj(refs));
  }
  const saved = await doc.save();
  return saved.buffer.slice(saved.byteOffset, saved.byteOffset + saved.byteLength) as ArrayBuffer;
}

async function namesOf(bytes: ArrayBuffer): Promise<string[][]> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  return doc.getPages().map((page) => {
    const annots = page.node.Annots();
    const names: string[] = [];
    for (let i = 0; annots && i < annots.size(); i++) {
      const value = annots.lookupMaybe(i, PDFDict)?.get(PDFName.of("NM"));
      names.push(value instanceof PDFString ? value.decodeText() : "");
    }
    return names;
  });
}

describe("ensureUniqueAnnotationNames", () => {
  it("returns the same bytes when every name is unique", async () => {
    const bytes = await makePdf([["a", "b"], ["c"]]);
    expect(await ensureUniqueAnnotationNames(bytes)).toBe(bytes);
  });

  it("renames names repeated on later pages and keeps the first page's", async () => {
    const bytes = await makePdf([["A0", "A1"], ["A0", "A1"], ["A1"]]);
    const fixed = await ensureUniqueAnnotationNames(bytes);
    expect(fixed).not.toBe(bytes);
    expect(await namesOf(fixed)).toEqual([["A0", "A1"], ["A0-p1", "A1-p1"], ["A1-p2"]]);
  });

  it("renames a repeat within one page and never collides with an existing name", async () => {
    const bytes = await makePdf([["A", "A"], ["A-p1"]]);
    const names = (await namesOf(await ensureUniqueAnnotationNames(bytes))).flat();
    expect(new Set(names).size).toBe(names.length);
  });

  it("ignores annotations without a name", async () => {
    const bytes = await makePdf([[null, null], [null]]);
    expect(await ensureUniqueAnnotationNames(bytes)).toBe(bytes);
  });

  it("returns the input when it is not a PDF", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const junk = new TextEncoder().encode("not a pdf").buffer;
    expect(await ensureUniqueAnnotationNames(junk)).toBe(junk);
  });
});

describe("ensureUniqueAnnotationNames, what it reads", () => {
  async function dimensionsPdf(): Promise<ArrayBuffer> {
    const doc = await PDFDocument.create();
    const page = doc.addPage([300, 400]);
    page.setRotation({ type: "degrees" as never, angle: 90 });
    const line = (name: string, extra: Record<string, unknown>) =>
      doc.context.register(
        doc.context.obj({
          Type: "Annot",
          Subtype: "Line",
          IT: "LineDimension",
          Rect: [10, 10, 100, 100],
          L: [10, 10, 100, 10],
          NM: PDFString.of(name),
          ...extra,
        }),
      );
    page.node.set(
      PDFName.of("Annots"),
      doc.context.obj([
        line("revu", { LL: 10, LLE: 2, Cap: true }),
        line("ours", { EPDFCustom: PDFString.of('{"markup":{"v":1,"kind":"length"}}') }),
      ]),
    );
    const saved = await doc.save();
    return saved.buffer.slice(saved.byteOffset, saved.byteOffset + saved.byteLength) as ArrayBuffer;
  }

  it("reads another program's dimensions and leaves ours to their own fields and the defaults", async () => {
    let extras: Parameters<NonNullable<Parameters<typeof ensureUniqueAnnotationNames>[1]>>[0] | undefined;
    await ensureUniqueAnnotationNames(await dimensionsPdf(), (read) => (extras = read));
    expect([...(extras?.dimensions.keys() ?? [])]).toEqual(["revu"]);
    expect(extras?.dimensions.get("revu")).toEqual({ leader: 10, extension: 2, caption: "inline" });
  });

  it("reports how each page is rotated", async () => {
    let rotations: number[] | undefined;
    await ensureUniqueAnnotationNames(await dimensionsPdf(), (read) => (rotations = read.rotations));
    expect(rotations).toEqual([90]);
  });
});
