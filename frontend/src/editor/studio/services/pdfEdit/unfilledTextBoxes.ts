import { decodePDFRawStream, PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFRawStream, PDFString } from "@cantoo/pdf-lib";

const KEYS = {
  appearance: PDFName.of("AP"),
  calloutLine: PDFName.of("CL"),
  colour: PDFName.of("C"),
  name: PDFName.of("NM"),
  normal: PDFName.of("N"),
  subtype: PDFName.of("Subtype"),
};

/** A longer appearance is a drawing, not a line of typed text; it is left to the plugin. */
const MAX_STREAM_BYTES = 64 * 1024;

const TEXT_OBJECT = /\bBT\b[\s\S]*?\bET\b/g;
const PAINTS_AREA = /(?:^|\s)(?:f\*?|F|B\*?|b\*?|sh|Do)(?=\s|$)/;

/** Whether an appearance content stream draws text and nothing that fills or stamps an area. */
export function drawsTextOnly(content: string): boolean {
  if (!/\bBT\b/.test(content)) return false;
  return !PAINTS_AREA.test(content.replace(TEXT_OBJECT, " "));
}

function hexOf(array: PDFArray): string | null {
  if (array.size() !== 3) return null;
  const parts: string[] = [];
  for (let i = 0; i < 3; i++) {
    const value = array.lookup(i);
    if (!(value instanceof PDFNumber)) return null;
    parts.push(Math.round(Math.min(1, Math.max(0, value.asNumber())) * 255).toString(16).padStart(2, "0"));
  }
  return `#${parts.join("")}`;
}

function textOf(value: unknown): string | null {
  return value instanceof PDFString || value instanceof PDFHexString ? value.decodeText() : null;
}

/**
 * The plain text boxes in a file whose appearance stream paints text only while `/C` is set,
 * keyed by `/NM` to `/C` as `#rrggbb`. Other viewers show those boxes without a background, so
 * ours must not fill them with `/C`. Boxes with a callout line or no readable appearance are left
 * out.
 *
 * The annotation engine invents a name for a box that has none, which this cannot know, so such a
 * box is given one here (not in `taken`, the names already in use, which grows) and `named` says
 * the document changed and must be the bytes the viewer opens.
 */
export function readUnfilledTextBoxes(doc: PDFDocument, taken: Set<string>): { boxes: Map<string, string>; named: boolean } {
  const result = new Map<string, string>();
  let named = false;
  doc.getPages().forEach((page, pageIndex) => {
    const annots = page.node.Annots();
    for (let i = 0; annots && i < annots.size(); i++) {
      const annotation = annots.lookupMaybe(i, PDFDict);
      if (!annotation || annotation.lookupMaybe(KEYS.subtype, PDFName)?.decodeText() !== "FreeText") continue;
      if (annotation.has(KEYS.calloutLine)) continue;
      const colourArray = annotation.lookupMaybe(KEYS.colour, PDFArray);
      const colour = colourArray && hexOf(colourArray);
      const stream = annotation.lookupMaybe(KEYS.appearance, PDFDict)?.lookup(KEYS.normal);
      if (!colour || !(stream instanceof PDFRawStream)) continue;
      if (stream.getContentsSize() > MAX_STREAM_BYTES) continue;
      try {
        const content = new TextDecoder("latin1").decode(decodePDFRawStream(stream).decode());
        if (!drawsTextOnly(content)) continue;
        let name = textOf(annotation.lookup(KEYS.name));
        if (!name) {
          name = `unfilled-p${pageIndex}-${i}`;
          for (let n = 2; taken.has(name); n++) name = `unfilled-p${pageIndex}-${i}-${n}`;
          taken.add(name);
          annotation.set(KEYS.name, PDFString.of(name));
          named = true;
        }
        result.set(name, colour);
      } catch {
        // An appearance this cannot decode keeps the plugin's drawing.
      }
    }
  });
  return { boxes: result, named };
}
