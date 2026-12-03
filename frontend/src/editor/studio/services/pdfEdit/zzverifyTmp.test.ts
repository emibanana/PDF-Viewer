import { describe, it } from "vitest";
import { readFileSync, writeFileSync } from "node:fs";
import { PDFDocument, PDFName, PDFString, PDFHexString } from "@cantoo/pdf-lib";
import { ensureFreeTextAppearances } from "./freeTextAppearance";
import { layoutRich } from "./richTextLayout";
import { parseRichHtml } from "../markups/richText";

const D = process.env.VOUT as string;
const out: Record<string, unknown> = {};

describe("tmp", () => {
  it("engine output through ensureFreeTextAppearances", async () => {
    const res = await ensureFreeTextAppearances(new Uint8Array(readFileSync(D + "/saved.pdf")));
    writeFileSync(D + "/saved2.pdf", res);
    const doc = await PDFDocument.load(res);
    const a = (doc.getPages()[0].node.lookup(PDFName.of("Annots")) as any).lookup(0);
    out.rc = a.lookup(PDFName.of("RC"))?.constructor.name;
    out.contents = a.lookup(PDFName.of("Contents"))?.decodeText();
    out.custom = a.lookup(PDFName.of("EPDFCustom"))?.constructor.name;
  });
  it("foreign edit after our save is overwritten", async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([300, 200]);
    const ctx = doc.context;
    const ap = ctx.stream("BT /F 12 Tf (Edited elsewhere) Tj ET", { Type: "XObject", Subtype: "Form", BBox: [0, 0, 200, 60] });
    const a = ctx.obj({ Type: "Annot", Subtype: "FreeText", Rect: [10, 100, 210, 160], DA: PDFString.of("0 g /Helv 12 Tf"), Contents: PDFString.of("Edited elsewhere"), AP: { N: ctx.register(ap) },
      EPDFCustom: PDFString.of(JSON.stringify({ richText: { v: 1, paragraphs: [[{ text: "Old styled", bold: true }]] } })) });
    page.node.set(PDFName.of("Annots"), ctx.obj([ctx.register(a)]));
    const res = await ensureFreeTextAppearances(await doc.save());
    const d2 = await PDFDocument.load(res);
    const a2 = (d2.getPages()[0].node.lookup(PDFName.of("Annots")) as any).lookup(0);
    out.foreignEditContents = a2.lookup(PDFName.of("Contents")).decodeText();
  });
  it("non-WinAnsi text: Contents/RC overwritten with ?", async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([300, 200]);
    const ctx = doc.context;
    const ap = ctx.stream("", { Type: "XObject", Subtype: "Form", BBox: [0, 0, 200, 60] });
    const a = ctx.obj({ Type: "Annot", Subtype: "FreeText", Rect: [10, 100, 210, 160], DA: PDFString.of("0 g /Helv 12 Tf"), Contents: PDFHexString.fromText("\u65e5\u672c\u8a9e bold"), AP: { N: ctx.register(ap) },
      EPDFCustom: PDFHexString.fromText(JSON.stringify({ richText: { v: 1, paragraphs: [[{ text: "\u65e5\u672c\u8a9e ", italic: true }, { text: "bold", bold: true }]] } })) });
    page.node.set(PDFName.of("Annots"), ctx.obj([ctx.register(a)]));
    const res = await ensureFreeTextAppearances(await doc.save());
    const d2 = await PDFDocument.load(res);
    const a2 = (d2.getPages()[0].node.lookup(PDFName.of("Annots")) as any).lookup(0);
    out.cjkContentsAfter = a2.lookup(PDFName.of("Contents")).decodeText();
    out.cjkCustomStill = a2.lookup(PDFName.of("EPDFCustom")).decodeText().slice(0, 60);
  });
  it("mid-word run split wraps inside a word; parse edge cases", async () => {
    const mk = (w: number) => (b: boolean, i: boolean) => ({ key: "k", font: { widthOfTextAtSize: (t: string, s: number) => t.length * s * 0.5, ascentAtSize: (s: number) => s * 0.7 } });
    const lines = layoutRich([[{ text: "unbelie" }, { text: "vable", bold: true }]], { size: 10, colour: "#000000" }, 40, mk(40));
    out.midWord = lines.map((l) => l.pieces.map((p) => p.text).join("|"));
    out.blankParas = parseRichHtml("<p>a</p><p></p><p>b</p>").map((p) => p.map((r) => r.text).join(""));
    out.blankParasSpan = parseRichHtml('<p dir="ltr"><span>a</span></p><p dir="ltr"><span></span></p><p dir="ltr"><span>b</span></p>').map((p) => p.map((r) => r.text).join(""));
    out.chromeDivs = parseRichHtml("line1<div>line2</div><div><br></div><div>x</div>").map((p) => p.map((r) => r.text).join(""));
    out.nbspEntities = parseRichHtml("<div>a&nbsp;&nbsp;b &amp;lt; &#x41;&#65; &unknown;</div>").map((p) => p.map((r) => r.text).join(""));
    out.nested = JSON.stringify(parseRichHtml('<div><span style="font-weight:bold"><span style="font-style:italic">x</span>y</span>z</div>'));
    out.xxxLarge = JSON.stringify(parseRichHtml('<div><span style="font-size: xxx-large">big</span></div>'));
    out.fontTag7 = JSON.stringify(parseRichHtml('<div><font size="7">big</font></div>'));
    const t = performance.now();
    parseRichHtml("<div>" + "<span>a</span>".repeat(50000) + "</div>");
    out.hugeMs = Math.round(performance.now() - t);
    const t2 = performance.now();
    parseRichHtml("<div>" + "<b>".repeat(50000) + "x</div>");
    out.deepMs = Math.round(performance.now() - t2);
    const t3 = performance.now();
    parseRichHtml("<div>" + "<div>".repeat(20000) + "x</div>");
    out.manyDivs = Math.round(performance.now() - t3);
    writeFileSync(D + "/out.json", JSON.stringify(out, null, 1));
  });
});
