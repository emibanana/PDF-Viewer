// @vitest-environment node
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { test } from "vitest";
import { PDFDocument, PDFDict, PDFName, PDFRawStream, PDFRef, PDFString, decodePDFRawStream } from "@cantoo/pdf-lib";
import { init } from "@embedpdf/pdfium";
// @ts-expect-error probe only
import { a as PdfiumNative } from "../../../../../node_modules/@embedpdf/engines/dist/direct-engine-C8xTbxym.js";

const DIR = "C:/Users/restorial/AppData/Local/Temp/claude/s/419808285548/scratchpad";
const K = (s: string) => PDFName.of(s);

test("probe", async () => {
  const source = await readFile(`${DIR}/wp.pdf`);
  const wasmBinary = await readFile(createRequire(import.meta.url).resolve("@embedpdf/pdfium/pdfium.wasm"));
  const m: any = await init({ wasmBinary: wasmBinary as unknown as ArrayBuffer });
  const native: any = new PdfiumNative(m, {});
  for (const variant of ["asIs"]) {
    const doc = await PDFDocument.load(source);
    const annots = doc.getPages()[5].node.Annots()!;
    for (let i = 0; i < annots.size(); i++) {
      const annot = annots.lookup(i, PDFDict);
      if (String(annot.get(K("IT"))) !== "/SquareImage") continue;
      const ref = annot.lookup(K("AP"), PDFDict).get(K("N")) as PDFRef;
      const form = doc.context.lookup(ref) as PDFRawStream;
      const content = Buffer.from(decodePDFRawStream(form).decode()).toString("latin1");
      const res = form.dict.get(K("Resources"))!;
      const [l, b, r, t] = [29.934, 23.651, 363.388, 683.745];
      const w = r - l;
      const h = t - b;
      const make = (text: string, dict: Record<string, unknown>) =>
        doc.context.register(doc.context.stream(text, { Type: "XObject", Subtype: "Form", BBox: [0, 0, w, h], ...dict } as never));
      let next = ref;
      if (variant === "inline") next = make(`q 1 0 0 1 ${-l} ${-b} cm ${content} Q`, { Resources: res });
      if (variant === "imageOnly") next = make(`q ${w} 0 0 ${h} 0 0 cm /Image Do Q`, { Resources: res });
      if (variant === "nested") {
        const inner = make(`q ${w} 0 0 ${h} 0 0 cm /Image Do Q`, { Resources: res });
        next = make("/F Do", { Resources: { XObject: { F: inner } } });
      }
      annot.set(K("AP"), doc.context.obj({ N: next }));
      annot.set(K("Subtype"), K("Stamp"));
      for (const key of ["IT", "RD", "BS"]) annot.delete(K(key));
      annot.set(K("NM"), PDFString.of("img"));
    }
    const bytes = await doc.save({ useObjectStreams: false });
    const pdf = await native.openDocumentBuffer({ id: variant, content: bytes.buffer }, { normalizeRotation: true }).toPromise();
    const page = pdf.pages[5];
    const annot = (await native.getPageAnnotations(pdf, page).toPromise()).find((a: any) => a.id === "img");
    const show = async (label: string, a: any) => {
      const image = await native.renderPageAnnotationRaw(pdf, page, a, { scaleFactor: 0.5, dpr: 1 }).toPromise();
      let opaque = 0;
      for (let i = 3; i < image.data.length; i += 4) if (image.data[i]) opaque++;
      console.log("result", variant, label, (opaque / (image.data.length / 4)).toFixed(2));
    };
    console.log("result fields", JSON.stringify({ ...annot, rect: undefined }));
    await show("before", annot);
    const bigger = { ...annot, rect: { origin: annot.rect.origin, size: { width: annot.rect.size.width * 1.2, height: annot.rect.size.height * 1.2 } } };
    const calls: string[] = [];
    let target = 0;

    const originals: Record<string, unknown> = { FPDFAnnot_GetAP: m.FPDFAnnot_GetAP };
    for (const key of Object.keys(m)) {
      if (typeof m[key] !== "function" || !/^(E?FPDF|EPDF)/.test(key)) continue;
      originals[key] = m[key];
      m[key] = (...args: unknown[]) => {
        const out = (originals[key] as (...a: unknown[]) => unknown)(...args);
        if (key === "EPDFPage_GetAnnotByName") target = out as number;
        const length = target && key !== "FPDFPage_CloseAnnot" ? (originals.FPDFAnnot_GetAP as (...a: unknown[]) => number)(target, 0, 0, 0) : -1;
        calls.push(`${key}[ap ${length}]`);
        return out;
      };
    }
    await native.updatePageAnnotation(pdf, page, variant === "noBlend" ? { ...bigger, blendMode: undefined } : bigger).toPromise();
    Object.assign(m, originals);
    console.log("result calls", calls.join(" "));
    await show("after", bigger);
    const saved = await native.saveAsCopy(pdf).toPromise();
    const out = await PDFDocument.load(saved);
    const list = out.getPages()[5].node.Annots()!;
    for (let i = 0; i < list.size(); i++) {
      const a = list.lookup(i, PDFDict);
      if (!String(a.get(K("Subtype"))).includes("Stamp")) continue;
      const dump = (obj: any, depth: number) => {
        const stream = out.context.lookup(obj) as PDFRawStream;
        if (!stream?.dict) return;
        console.log("result  ", " ".repeat(depth * 2), ["BBox", "Matrix"].map((k) => String(stream.dict.get(K(k)))).join(" "), Buffer.from(decodePDFRawStream(stream).decode()).toString("latin1").slice(0, 90).replace(/\n/g, " "));
        const resources = stream.dict.lookup(K("Resources"));
        const x = resources instanceof PDFDict ? resources.lookup(K("XObject")) : undefined;
        if (depth < 3 && x instanceof PDFDict) for (const [name, child] of x.entries()) { console.log("result  ", " ".repeat(depth * 2), String(name), String(child)); dump(child, depth + 1); }
      };
      console.log("result  annot", String(a.get(K("NM"))), String(a.get(K("Rect"))), String(a.get(K("F"))), String(a.get(K("CA"))));
      dump(a.lookup(K("AP"), PDFDict).get(K("N")), 0);
    }
  }
});
