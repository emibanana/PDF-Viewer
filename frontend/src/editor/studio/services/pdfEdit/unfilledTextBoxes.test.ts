import { PDFDocument, PDFName, PDFString } from "@cantoo/pdf-lib";
import { beforeEach, describe, expect, it } from "vitest";
import { drawsTextOnly, readUnfilledTextBoxes } from "./unfilledTextBoxes";
import { isFileColourUnpainted, rememberUnfilledTextBoxes, resetUnfilledTextBoxesForTests } from "../markups/unfilledTextBoxes";

const TEXT_ONLY = "q 1 0 0 1 0 0 cm 10 10 100 12 re W n BT /Helv 10 Tf 0 0 0 rg 10 12 Td (Hello) Tj ET Q";

async function documentWith(boxes: Array<{ name?: string; colour: number[]; content: string; callout?: boolean }>) {
  const doc = await PDFDocument.create();
  const page = doc.addPage([200, 200]);
  const refs = boxes.map(({ name, colour, content, callout }) => {
    const stream = doc.context.flateStream(content, { Type: "XObject", Subtype: "Form", BBox: [0, 0, 200, 200] });
    const dict = doc.context.obj({
      Type: "Annot",
      Subtype: "FreeText",
      Rect: [10, 10, 110, 22],
      C: colour,
      AP: { N: doc.context.register(stream) },
    });
    if (name) dict.set(PDFName.of("NM"), PDFString.of(name));
    if (callout) dict.set(PDFName.of("CL"), doc.context.obj([10, 10, 50, 50]));
    return doc.context.register(dict);
  });
  page.node.set(PDFName.of("Annots"), doc.context.obj(refs));
  return PDFDocument.load(await doc.save());
}

describe("drawsTextOnly", () => {
  it("accepts text inside a clip and rejects area paints outside text", () => {
    expect(drawsTextOnly(TEXT_ONLY)).toBe(true);
    expect(drawsTextOnly("0 0 0 rg 0 0 100 12 re f " + TEXT_ONLY)).toBe(false);
    expect(drawsTextOnly("0 0 100 12 re B " + TEXT_ONLY)).toBe(false);
    expect(drawsTextOnly("0 0 100 12 re W n")).toBe(false);
  });
});

describe("readUnfilledTextBoxes", () => {
  it("lists boxes whose appearance paints only text, with /C as hex", async () => {
    const doc = await documentWith([
      { name: "typed", colour: [0, 0, 0], content: TEXT_ONLY },
      { name: "filled", colour: [1, 1, 0], content: "1 1 0 rg 0 0 100 12 re f " + TEXT_ONLY },
      { name: "empty", colour: [0, 0, 0], content: "" },
      { name: "callout", colour: [0, 0, 0], content: TEXT_ONLY, callout: true },
    ]);
    const { boxes, named } = readUnfilledTextBoxes(doc, new Set(["typed", "filled", "empty", "callout"]));
    expect([...boxes]).toEqual([["typed", "#000000"]]);
    expect(named).toBe(false);
  });

  it("gives a nameless box a name nothing else has", async () => {
    const doc = await documentWith([{ colour: [0, 0, 0], content: TEXT_ONLY }]);
    const { boxes, named } = readUnfilledTextBoxes(doc, new Set(["unfilled-p0-0"]));
    expect([...boxes]).toEqual([["unfilled-p0-0-2", "#000000"]]);
    expect(named).toBe(true);
  });
});

describe("isFileColourUnpainted", () => {
  beforeEach(resetUnfilledTextBoxesForTests);

  it("holds only while the box keeps the colour the file gave it", () => {
    rememberUnfilledTextBoxes([["typed", "#000000"]]);
    expect(isFileColourUnpainted("typed", "#000000")).toBe(true);
    expect(isFileColourUnpainted("typed", "#FFFF00")).toBe(false);
    expect(isFileColourUnpainted("other", "#000000")).toBe(false);
  });
});
