import {
  decodePDFRawStream,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFString,
} from "@cantoo/pdf-lib";
import type { CalloutFont, CalloutShape } from "@editor/services/markups/calloutShapes";
import { IDENTITY, multiply, parseAppearanceVectors, type Matrix } from "@editor/services/pdfEdit/appearanceVectors";

const KEYS = {
  appearance: PDFName.of("AP"),
  baseFont: PDFName.of("BaseFont"),
  bbox: PDFName.of("BBox"),
  calloutLine: PDFName.of("CL"),
  contents: PDFName.of("Contents"),
  font: PDFName.of("Font"),
  matrix: PDFName.of("Matrix"),
  name: PDFName.of("NM"),
  normal: PDFName.of("N"),
  rect: PDFName.of("Rect"),
  resources: PDFName.of("Resources"),
  rectangleDifferences: PDFName.of("RD"),
  subtype: PDFName.of("Subtype"),
};

/** An appearance this long is a drawing, not a text box with a leader; it stays with PDFium. */
const MAX_STREAM_BYTES = 64 * 1024;

function numbers(array: PDFArray | undefined): number[] {
  const result: number[] = [];
  for (let i = 0; array && i < array.size(); i++) {
    const value = array.lookup(i);
    if (value instanceof PDFNumber) result.push(value.asNumber());
  }
  return result;
}

function fontOf(baseFont: string): CalloutFont {
  const name = baseFont.toLowerCase();
  const family = /cour|mono/.test(name)
    ? '"Courier New", Courier, monospace'
    : /times|roman|serif|georgia/.test(name)
      ? '"Times New Roman", Times, serif'
      : "Helvetica, Arial, sans-serif";
  return { family, bold: /bold|black|heavy|bd/.test(name), italic: /italic|oblique|ital/.test(name) };
}

function fontsOf(appearance: PDFDict): Record<string, CalloutFont> {
  const fonts: Record<string, CalloutFont> = {};
  const table = appearance.lookupMaybe(KEYS.resources, PDFDict)?.lookupMaybe(KEYS.font, PDFDict);
  for (const key of table?.keys() ?? []) {
    const font = table?.lookupMaybe(key, PDFDict);
    const baseFont = font?.lookupMaybe(KEYS.baseFont, PDFName)?.decodeText() ?? "";
    fonts[key.decodeText()] = fontOf(baseFont);
  }
  return fonts;
}

/**
 * The matrix that puts what the appearance stream draws into the annotation's own space: its
 * `/Matrix`, then the fit of the transformed `/BBox` to `/Rect` that every viewer applies, then
 * a flip to y down measured from the rectangle's left and top.
 */
function toAnnotationSpace(appearance: PDFDict, rect: number[]): Matrix {
  const [rx0, ry0, rx1, ry1] = rect;
  const matrixValues = numbers(appearance.lookupMaybe(KEYS.matrix, PDFArray));
  const matrix: Matrix = matrixValues.length >= 6 ? (matrixValues.slice(0, 6) as Matrix) : IDENTITY;
  const box = numbers(appearance.lookupMaybe(KEYS.bbox, PDFArray));
  const [bx0, by0, bx1, by1] = box.length >= 4 ? box : rect;
  const corners = [
    [bx0, by0],
    [bx1, by0],
    [bx1, by1],
    [bx0, by1],
  ].map(([x, y]) => [matrix[0] * x + matrix[2] * y + matrix[4], matrix[1] * x + matrix[3] * y + matrix[5]]);
  const xs = corners.map(([x]) => x);
  const ys = corners.map(([, y]) => y);
  const left = Math.min(...xs);
  const bottom = Math.min(...ys);
  const width = Math.max(...xs) - left;
  const height = Math.max(...ys) - bottom;
  const sx = width > 0 ? (rx1 - rx0) / width : 1;
  const sy = height > 0 ? (ry1 - ry0) / height : 1;
  const fit: Matrix = [sx, 0, 0, sy, rx0 - left * sx, ry0 - bottom * sy];
  return multiply(multiply(matrix, fit), [1, 0, 0, -1, -rx0, ry1]);
}

function textOf(value: unknown): string | null {
  return value instanceof PDFString || value instanceof PDFHexString ? value.decodeText() : null;
}

/**
 * The callouts in a file that the annotation plugin would draw as a solid block: free text with a
 * leader line (`/CL`) and no `/RD`, so its text box is not recoverable from `/Rect`. Their
 * appearance stream does say where the box is, so that is read into vectors instead, keyed by
 * `/NM`. A callout with no readable appearance, or one that is not plain paths and text, is left
 * out and keeps whatever the plugin draws for it.
 */
export function readFlatCallouts(doc: PDFDocument): Map<string, CalloutShape> {
  const result = new Map<string, CalloutShape>();
  for (const page of doc.getPages()) {
    const annots = page.node.Annots();
    for (let i = 0; annots && i < annots.size(); i++) {
      const annotation = annots.lookupMaybe(i, PDFDict);
      if (!annotation || annotation.lookupMaybe(KEYS.subtype, PDFName)?.decodeText() !== "FreeText") continue;
      const line = numbers(annotation.lookupMaybe(KEYS.calloutLine, PDFArray));
      if (line.length < 4) continue;
      const differences = numbers(annotation.lookupMaybe(KEYS.rectangleDifferences, PDFArray));
      if (differences.some((value) => value !== 0)) continue;
      const name = textOf(annotation.lookup(KEYS.name));
      const rect = numbers(annotation.lookupMaybe(KEYS.rect, PDFArray));
      const stream = annotation.lookupMaybe(KEYS.appearance, PDFDict)?.lookup(KEYS.normal);
      if (!name || rect.length < 4 || !(stream instanceof PDFRawStream)) continue;
      if (stream.getContentsSize() > MAX_STREAM_BYTES) continue;
      try {
        const content = new TextDecoder("latin1").decode(decodePDFRawStream(stream).decode());
        const items = parseAppearanceVectors(content, toAnnotationSpace(stream.dict, rect));
        const leader = [];
        for (let k = 0; k + 1 < line.length; k += 2) leader.push({ x: line[k] - rect[0], y: rect[3] - line[k + 1] });
        if (items.length > 0) result.set(name, {
            items,
            leader,
            contents: textOf(annotation.lookup(KEYS.contents)) ?? "",
            fonts: fontsOf(stream.dict),
          });
      } catch {
        // An appearance this cannot read keeps the plugin's drawing.
      }
    }
  }
  return result;
}
