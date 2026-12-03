import { describe, it } from "vitest";
import { writeFileSync } from "node:fs";
import { PDFDocument, PDFName, PDFString, PDFHexString } from "@cantoo/pdf-lib";
import { ensureFreeTextAppearances } from "./freeTextAppearance";

const R = (text: string, o: Record<string, unknown> = {}) => ({ text, ...o });
const custom = (paragraphs: unknown[][]) => JSON.stringify({ richText: { v: 1, paragraphs } });

describe("tmp render", () => {
  it("builds", async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([420, 700]);
    const { context } = doc;
    const annots: any[] = [];
    const add = (rect: number[], da: string, q: number, extra: Record<string, unknown>) => {
      const ap = context.stream("", { Type: "XObject", Subtype: "Form", BBox: [0, 0, rect[2] - rect[0], rect[3] - rect[1]] });
      const a = context.obj({
        Type: "Annot", Subtype: "FreeText", Rect: rect, DA: PDFString.of(da), Q: q, F: 4,
        AP: { N: context.register(ap) }, ...extra,
      });
      annots.push(context.register(a));
    };
    add([10, 590, 410, 690], "0 0 0 rg /Helv 12 Tf", 0, {
      Contents: PDFString.of("x"),
      EPDFCustom: PDFString.of(custom([[R("Bold red underlined", { bold: true, colour: "#ff0000", underline: true }), R(" plain "), R("italic blue", { italic: true, colour: "#0000ff" }), R(" BIG24", { size: 24 }), R(" struck", { strike: true }), R(" and a long tail of text that must wrap inside the box nicely")]])),
    });
    add([10, 500, 410, 580], "0 0 0 rg /Helv 12 Tf", 1, {
      Contents: PDFString.of("x"), C: [1, 1, 0.8],
      EPDFCustom: PDFString.of(custom([[R("Centered ", { bold: true }), R("line one", { underline: true })], [R("second line", { italic: true, size: 16 })]])),
    });
    add([10, 410, 410, 490], "0 0 1 rg /TiRo 14 Tf", 2, {
      Contents: PDFString.of("x"), CA: 0.5, C: [0.8, 1, 0.8], BS: { W: 2 },
      EPDFCustom: PDFString.of(custom([[R("Right aligned times ", {}), R("bold", { bold: true }), R(" and ", {}), R("red", { colour: "#cc0000" })]])),
    });
    add([10, 330, 160, 400], "0 0 0 rg /Helv 12 Tf", 0, {
      Contents: PDFString.of("x"),
      EPDFCustom: PDFString.of(custom([[R("unbelie"), R("vable", { bold: true }), R(" supercalifragilistic word")]])),
    });
    add([170, 330, 410, 400], "0 0 0 rg /Cour 11 Tf", 0, {
      Contents: PDFString.of("x"),
      EPDFCustom: PDFHexString.fromText(custom([[R("Caf\u00e9 \u2014 \u65e5\u672c\u8a9e ", { bold: true }), R("\u20ac5 ok", { italic: true })]])),
    });
    add([10, 250, 410, 320], "0 0 0 rg /Helv 12 Tf", 0, {
      Contents: PDFString.of("foreign"),
      RC: PDFString.of('<?xml version="1.0"?><body xmlns="http://www.w3.org/1999/xhtml" style="font-size:12pt;font-family:Helvetica;color:#000000"><p dir="ltr"><span style="font-weight:bold;color:#00aa00">Foreign RC green bold</span> <span style="text-decoration:underline">underlined</span></p></body>'),
    });
    add([10, 20, 200, 120], "0 0 0 rg /Helv 12 Tf", 0, {
      Contents: PDFString.of("x"),
      EPDFCustom: PDFString.of(custom([[R("line1", { size: 20, bold: true })], [R("line2", { size: 20 })], [R("line3", { size: 20 })], [R("line4 clipped", { size: 20, colour: "#ff00ff" })]])),
    });
    // callout-like: has CL and IT, own richText should still be rebuilt by appearance code?
    add([220, 20, 410, 120], "0 0 0 rg /Helv 12 Tf", 0, {
      Contents: PDFString.of("callout"), IT: PDFName.of("FreeTextCallout"), CL: [220, 20, 260, 60],
      EPDFCustom: PDFString.of(custom([[R("callout styled", { bold: true })]])),
    });
    page.node.set(PDFName.of("Annots"), context.obj(annots));
    const bytes = await doc.save();
    const out = await ensureFreeTextAppearances(bytes);
    writeFileSync(process.env.VOUT + "/rich.pdf", out);
    const re = await PDFDocument.load(out);
    const first = re.getPages()[0].node.lookup(PDFName.of("Annots") as any) as any;
    const d = first.lookup(4);
    console.log("RC4", String(d.lookup(PDFName.of("RC"))?.constructor.name), "Contents", (d.lookup(PDFName.of("Contents")) as any).decodeText());
    console.log("RC0", ((first.lookup(0)).lookup(PDFName.of("RC")) as any).decodeText().slice(0, 400));
    console.log("callout contents", (first.lookup(7).lookup(PDFName.of("Contents")) as any).decodeText(), !!first.lookup(7).lookup(PDFName.of("RC")));
  });
});
