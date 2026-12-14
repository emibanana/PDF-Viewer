// @vitest-environment node
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PDFDict, PDFDocument, PDFName, PDFNumber, PDFString } from "@cantoo/pdf-lib";
import { createPdfiumEngine } from "@embedpdf/engines/pdfium-direct-engine";
import type { PdfEngine } from "@embedpdf/models";
import { normalizeMarkups } from "./markupNormalize";

const K = PDFName.of;

type Engine = PdfEngine<Blob> & {
  executor: {
    renderPageAnnotationRaw: (
      ...args: Parameters<PdfEngine["renderPageAnnotation"]>
    ) => ReturnType<PdfEngine["renderPageAnnotationRaw"]>;
  };
};

let engine: Engine;

beforeAll(async () => {
  const wasm = await readFile(createRequire(import.meta.url).resolve("@embedpdf/pdfium/pdfium.wasm"));
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(wasm)),
  );
  engine = (await createPdfiumEngine("pdfium.wasm")) as unknown as Engine;
});

afterAll(() => {
  vi.unstubAllGlobals();
});

/** A rectangle holding a picture the way Revu writes it: drawn at page coordinates, moved by `/Matrix`. */
async function pictureInRectangle(): Promise<PDFDocument> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 400]);
  const image = doc.context.register(
    doc.context.stream(new Uint8Array([200, 0, 0]), {
      Type: "XObject",
      Subtype: "Image",
      Width: 1,
      Height: 1,
      ColorSpace: "DeviceRGB",
      BitsPerComponent: 8,
    }),
  );
  const form = doc.context.register(
    doc.context.stream("q 100 0 0 80 30 40 cm /Image Do Q", {
      Type: "XObject",
      Subtype: "Form",
      BBox: [30, 40, 130, 120],
      Matrix: [1, 0, 0, 1, -30, -40],
      Resources: { XObject: { Image: image } },
    }),
  );
  const annot = doc.context.obj({
    Type: "Annot",
    Subtype: "Square",
    IT: "SquareImage",
    Rect: [30, 40, 130, 120],
    NM: PDFString.of("picture"),
    F: 4,
    AP: { N: form },
  });
  page.node.set(K("Annots"), doc.context.obj([doc.context.register(annot)]));
  return doc;
}

async function painted(doc: PDFDocument): Promise<{ before: number; after: number }> {
  const bytes = await doc.save();
  const pdf = await engine.openDocumentBuffer({ id: "picture", content: bytes.slice().buffer }).toPromise();
  const page = pdf.pages[0];
  const [annotation] = await engine.getPageAnnotations(pdf, page).toPromise();
  const share = async (target: typeof annotation) => {
    const { data } = await engine.executor.renderPageAnnotationRaw(pdf, page, target).toPromise();
    let opaque = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i] > 0) opaque++;
    return opaque / (data.length / 4);
  };
  const before = await share(annotation);
  const { origin, size } = annotation.rect;
  const bigger = { ...annotation, rect: { origin, size: { width: size.width * 1.5, height: size.height * 1.5 } } };
  await engine.updatePageAnnotation(pdf, page, bigger).toPromise();
  const after = await share(bigger);
  await engine.closeDocument(pdf).toPromise();
  return { before, after };
}

describe("a picture held in a rectangle", () => {
  it("opens as a stamp that keeps its drawing when resized", async () => {
    const doc = await pictureInRectangle();

    expect(normalizeMarkups(doc, new Set()).changed).toBe(true);

    const annot = doc.getPage(0).node.Annots()!.lookup(0, PDFDict);
    expect(annot.get(K("Subtype"))).toBe(K("Stamp"));
    const { before, after } = await painted(doc);
    expect(before).toBeGreaterThan(0.95);
    expect(after).toBeGreaterThan(0.95);
  });
});

function textBox(doc: PDFDocument, entries: Record<string, unknown>): PDFDict {
  const annot = doc.context.obj({ Type: "Annot", Subtype: "FreeText", Rect: [10, 10, 210, 60], ...entries } as never);
  doc.addPage([400, 400]).node.set(K("Annots"), doc.context.obj([doc.context.register(annot)]));
  return annot as PDFDict;
}

describe("another program's text box", () => {
  it("reads its size from the style string and insets the text by the border alone", async () => {
    const doc = await PDFDocument.create();
    const annot = textBox(doc, {
      Contents: PDFString.of("Hob"),
      DA: PDFString.of("0 0 1 rg /Helv 4 Tf"),
      DS: PDFString.of("font: Helvetica 18pt; text-align:center; margin:3pt"),
      CL: [0, 0, 5, 5],
    });

    const { extras } = normalizeMarkups(doc, new Set());

    expect(annot.lookup(K("DA"), PDFString).decodeText()).toBe("0 0 1 rg /Helv 18 Tf");
    expect(annot.lookup(K("Q"), PDFNumber).asNumber()).toBe(1);
    // A leader without the callout intent is one no viewer draws.
    expect(annot.has(K("CL"))).toBe(false);
    expect([...extras.values()][0].text?.margin).toBe(0);
  });

  it("writes bold into the default appearance when only the drawing says so", async () => {
    const doc = await PDFDocument.create();
    const font = doc.context.register(doc.context.obj({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica-Bold" }));
    const form = doc.context.stream("BT /Helv 24 Tf (Hoist) Tj ET", {
      Type: "XObject",
      Subtype: "Form",
      BBox: [10, 10, 210, 60],
      Resources: { Font: { Helv: font } },
    });
    const annot = textBox(doc, {
      Contents: PDFString.of("Hoist"),
      DA: PDFString.of("0 0 1 rg /Helv 24 Tf"),
      AP: { N: doc.context.register(form) },
    });

    normalizeMarkups(doc, new Set());

    expect(annot.lookup(K("DA"), PDFString).decodeText()).toBe("0 0 1 rg /HeBo 24 Tf");
  });

  it("names a shape whose own fill opacity has to be remembered", async () => {
    const doc = await PDFDocument.create();
    const annot = doc.context.obj({ Type: "Annot", Subtype: "Square", Rect: [0, 0, 10, 10], FillOpacity: 0.3 });
    doc.addPage().node.set(K("Annots"), doc.context.obj([doc.context.register(annot)]));

    const { extras, changed } = normalizeMarkups(doc, new Set(["markup-p0-0"]));

    expect(changed).toBe(true);
    expect(extras.get("markup-p0-0-2")?.fillOpacity).toBeCloseTo(0.3);
  });
});
