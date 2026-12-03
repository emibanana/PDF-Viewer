import { describe, expect, it } from "vitest";
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFString, decodePDFRawStream, PDFRawStream } from "@cantoo/pdf-lib";
import { ensureFreeTextAppearances, standardFontFor } from "./freeTextAppearance";

async function pdfWithTextBox(opts: {
  contents: string;
  da: string;
  color?: number[];
  apContent?: string;
  extra?: Record<string, PDFString | PDFHexString>;
}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([300, 300]);
  const { context } = doc;
  const apStream = context.stream(opts.apContent ?? "/GS gs ", {
    Type: "XObject",
    Subtype: "Form",
    BBox: [0, 0, 200, 60],
  });
  const annot = context.obj({
    Type: "Annot",
    Subtype: "FreeText",
    Rect: [20, 200, 220, 260],
    Contents: PDFString.of(opts.contents),
    DA: PDFString.of(opts.da),
    Q: 0,
    F: 4,
    AP: { N: context.register(apStream) },
    ...(opts.color ? { C: opts.color } : {}),
    ...opts.extra,
  });
  page.node.set(PDFName.of("Annots"), context.obj([context.register(annot)]));
  return doc.save();
}

async function firstAnnot(bytes: Uint8Array): Promise<PDFDict> {
  const doc = await PDFDocument.load(bytes);
  const annots = doc.getPages()[0].node.lookup(PDFName.of("Annots"), PDFArray);
  return annots.lookup(0, PDFDict);
}

function streamText(annot: PDFDict): string {
  const ap = annot.lookup(PDFName.of("AP"), PDFDict);
  const stream = ap.lookup(PDFName.of("N"));
  const bytes =
    stream instanceof PDFRawStream
      ? decodePDFRawStream(stream).decode()
      : (stream as { getContents(): Uint8Array }).getContents();
  return new TextDecoder("latin1").decode(bytes);
}

describe("standardFontFor", () => {
  it("maps DA names to standard fonts", () => {
    expect(standardFontFor("FXF_Courier").key).toBe("Cour");
    expect(standardFontFor("FXF_Helvetica_Bold").key).toBe("HeBo");
    expect(standardFontFor("TiRo").key).toBe("TiRo");
    expect(standardFontFor("Unknown").key).toBe("Helv");
  });
});

describe("ensureFreeTextAppearances", () => {
  it("draws the text in the box's own font, size and colour", async () => {
    const input = await pdfWithTextBox({
      contents: "Hello world",
      da: "0.5 0 0 rg /FXF_Courier 18 Tf",
    });
    const annot = await firstAnnot(await ensureFreeTextAppearances(input));
    const content = streamText(annot);
    expect(content).toMatch(/\bTj\b/);
    expect(content).toContain("/Cour 18 Tf");
    expect(content).toContain("0.5 0 0 rg");
    const da = (annot.lookup(PDFName.of("DA")) as PDFString).decodeText();
    expect(da).toContain("/Cour 18 Tf");
  });

  it("wraps long text inside the box", async () => {
    const input = await pdfWithTextBox({
      contents: "one two three four five six seven eight nine ten eleven twelve",
      da: "0 0 0 rg /Helv 14 Tf",
    });
    const content = streamText(await firstAnnot(await ensureFreeTextAppearances(input)));
    expect((content.match(/\bTj\b/g) ?? []).length).toBeGreaterThan(1);
  });

  it("fills the background from /C and leaves it out when absent", async () => {
    const withBg = streamText(
      await firstAnnot(
        await ensureFreeTextAppearances(await pdfWithTextBox({ contents: "x", da: "0 0 0 rg /Helv 12 Tf", color: [1, 1, 0] })),
      ),
    );
    expect(withBg).toContain("1 1 0 rg 0 0 200 60 re f");
    const without = streamText(
      await firstAnnot(await ensureFreeTextAppearances(await pdfWithTextBox({ contents: "x", da: "0 0 0 rg /Helv 12 Tf" }))),
    );
    expect(without).not.toContain(" re f");
  });

  it("leaves a box that already has text in its appearance alone", async () => {
    const input = await pdfWithTextBox({
      contents: "Keep me",
      da: "0 0 0 rg /Helv 12 Tf",
      apContent: "BT /F1 12 Tf (Keep me) Tj ET",
    });
    expect(await ensureFreeTextAppearances(input)).toBe(input);
  });

  it("returns the same bytes when there is no text box", async () => {
    const doc = await PDFDocument.create();
    doc.addPage();
    const bytes = await doc.save();
    expect(await ensureFreeTextAppearances(bytes)).toBe(bytes);
  });

  it("replaces characters Helvetica cannot draw instead of failing", async () => {
    const input = await pdfWithTextBox({
      contents: "Hi 你好",
      da: "0 0 0 rg /Helv 12 Tf",
    });
    const out = await ensureFreeTextAppearances(input);
    expect(streamText(await firstAnnot(out))).toMatch(/\bTj\b/);
  });

  describe("styled runs", () => {
    const own = (paragraphs: unknown) => ({ EPDFCustom: PDFString.of(JSON.stringify({ richText: { v: 1, paragraphs } })) });

    it("draws each run in its own font, colour and decoration, and writes /RC for other programs", async () => {
      const input = await pdfWithTextBox({
        contents: "Bold red words",
        da: "0 0 0 rg /Helv 12 Tf",
        extra: own([[{ text: "Bold red", bold: true, colour: "#ff0000", underline: true }, { text: " words" }]]),
      });
      const annot = await firstAnnot(await ensureFreeTextAppearances(input));
      const content = streamText(annot);
      expect(content).toContain("/HeBo 12 Tf");
      expect(content).toContain("/Helv 12 Tf");
      expect(content).toContain("1 0 0 rg");
      expect(content).toMatch(/ re f/);
      const rc = (annot.lookup(PDFName.of("RC")) as PDFString).decodeText();
      expect(rc).toContain("font-weight:bold");
      expect(rc).toContain("color:#ff0000");
      expect(rc).toContain("text-decoration:underline");
    });

    it("replaces an appearance the engine left with text in it, since the runs are ours", async () => {
      const input = await pdfWithTextBox({
        contents: "x",
        da: "0 0 0 rg /Helv 12 Tf",
        apContent: "BT /F1 12 Tf (stale) Tj ET",
        extra: own([[{ text: "x", italic: true }]]),
      });
      const content = streamText(await firstAnnot(await ensureFreeTextAppearances(input)));
      expect(content).not.toContain("stale");
      expect(content).toContain("/HeOb 12 Tf");
    });

    it("uses the sizes of the runs to space the lines", async () => {
      const input = await pdfWithTextBox({
        contents: "a\nb",
        da: "0 0 0 rg /Helv 10 Tf",
        extra: own([[{ text: "a", size: 30 }], [{ text: "b" }]]),
      });
      const content = streamText(await firstAnnot(await ensureFreeTextAppearances(input)));
      const ys = [...content.matchAll(/1 0 0 1 [\d.]+ ([\d.]+) Tm/g)].map((m) => Number(m[1]));
      expect(ys).toHaveLength(2);
      expect(ys[0] - ys[1]).toBeGreaterThan(10 * 1.2 * 1.5); // a plain 10pt box would space them 12 apart
    });

    it("reads an /RC another program wrote when the box has no text in its appearance", async () => {
      const rc =
        '<body xmlns="http://www.w3.org/1999/xhtml" style="font-size:12pt;font-family:Helvetica;color:#000000"><p><span style="font-weight:bold">Hi</span></p></body>';
      const input = await pdfWithTextBox({ contents: "Hi", da: "0 0 0 rg /Helv 12 Tf", extra: { RC: PDFString.of(rc) } });
      expect(streamText(await firstAnnot(await ensureFreeTextAppearances(input)))).toContain("/HeBo 12 Tf");
    });

    it("leaves another program's box alone when its appearance already has text", async () => {
      const input = await pdfWithTextBox({
        contents: "Hi",
        da: "0 0 0 rg /Helv 12 Tf",
        apContent: "BT /F1 12 Tf (Hi) Tj ET",
        extra: { RC: PDFString.of('<body><p><b>Hi</b></p></body>') },
      });
      expect(await ensureFreeTextAppearances(input)).toBe(input);
    });

    it("drops our stale runs and /RC when /Contents was edited since", async () => {
      const input = await pdfWithTextBox({
        contents: "Edited since",
        da: "0 0 0 rg /Helv 12 Tf",
        extra: {
          ...own([[{ text: "Old styled", bold: true }]]),
          RC: PDFString.of('<body><p><span style="font-weight:bold">Old styled</span></p></body>'),
        },
      });
      const annot = await firstAnnot(await ensureFreeTextAppearances(input));
      expect(annot.has(PDFName.of("RC"))).toBe(false);
      expect(streamText(annot)).not.toContain("/HeBo");
      expect((annot.lookup(PDFName.of("Contents")) as PDFString).decodeText()).toBe("Edited since");
    });

    it("drops the stale /RC even when the engine already drew the new text", async () => {
      const input = await pdfWithTextBox({
        contents: "Brand new text",
        da: "0 0 0 rg /Helv 12 Tf",
        apContent: "BT /F1 12 Tf (Brand new text) Tj ET",
        extra: {
          EPDFCustom: PDFString.of(JSON.stringify({ richText: { v: 1, paragraphs: [] } })),
          RC: PDFString.of('<body><p><span style="font-weight:bold">Hello bold</span></p></body>'),
        },
      });
      const annot = await firstAnnot(await ensureFreeTextAppearances(input));
      expect(annot.has(PDFName.of("RC"))).toBe(false);
    });

    it("keeps an /RC that still matches /Contents when our runs went stale", async () => {
      const input = await pdfWithTextBox({
        contents: "Edited elsewhere",
        da: "0 0 0 rg /Helv 12 Tf",
        extra: {
          ...own([[{ text: "Old styled", bold: true }]]),
          RC: PDFString.of('<body><p><span style="font-style:italic">Edited elsewhere</span></p></body>'),
        },
      });
      const out = await ensureFreeTextAppearances(input);
      expect(streamText(await firstAnnot(out))).toContain("/HeOb");
    });

    it("keeps the real text in /Contents and writes /RC as a literal string pdf.js can read", async () => {
      const input = await pdfWithTextBox({
        contents: "",
        da: "0 0 0 rg /Helv 12 Tf",
        extra: {
          EPDFCustom: PDFHexString.fromText(JSON.stringify({ richText: { v: 1, paragraphs: [[{ text: "日本 (bold)", bold: true }]] } })),
          Contents: PDFHexString.fromText("日本 (bold)"),
        },
      });
      const annot = await firstAnnot(await ensureFreeTextAppearances(input));
      expect((annot.lookup(PDFName.of("Contents")) as { decodeText(): string }).decodeText()).toBe("日本 (bold)");
      const rc = annot.lookup(PDFName.of("RC"));
      expect(rc).toBeInstanceOf(PDFString);
      expect((rc as PDFString).decodeText()).toContain("&#26085;&#26412; (bold)");
    });
  });
});
