import { PDFArray, PDFBool, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFRef, PDFString } from "@cantoo/pdf-lib";
import {
  DEFAULT_DIMENSION_STYLE,
  captionOrigin,
  dimensionGeometry,
  type DimensionGeometry,
  type DimensionStyle,
} from "@editor/services/markups/dimensionGeometry";
import type { MarkupCustom, MarkupPoint } from "@editor/services/markups/markupModel";

const KEYS = {
  appearance: PDFName.of("AP"),
  border: PDFName.of("BS"),
  caption: PDFName.of("Cap"),
  captionPosition: PDFName.of("CP"),
  color: PDFName.of("C"),
  contents: PDFName.of("Contents"),
  interiorColor: PDFName.of("IC"),
  leaderExtension: PDFName.of("LLE"),
  leaderLength: PDFName.of("LL"),
  lineEndings: PDFName.of("LE"),
  linePoints: PDFName.of("L"),
  rect: PDFName.of("Rect"),
  width: PDFName.of("W"),
};

const FONT_NAME = "Helv";

function numbers(array: PDFArray | undefined): number[] {
  const result: number[] = [];
  for (let i = 0; array && i < array.size(); i++) {
    const value = array.lookup(i);
    if (value instanceof PDFNumber) result.push(value.asNumber());
  }
  return result;
}

/** `/C` as the three components a viewer would draw with: a gray, an RGB, or a CMYK folded to RGB. */
function rgbOf(annot: PDFDict): [number, number, number] {
  const c = numbers(annot.lookupMaybe(KEYS.color, PDFArray));
  if (c.length === 1) return [c[0], c[0], c[0]];
  if (c.length === 3) return [c[0], c[1], c[2]];
  if (c.length === 4) return [(1 - c[0]) * (1 - c[3]), (1 - c[1]) * (1 - c[3]), (1 - c[2]) * (1 - c[3])];
  return [0, 0, 0];
}

function widthOf(annot: PDFDict): number {
  const width = annot.lookupMaybe(KEYS.border, PDFDict)?.lookupMaybe(KEYS.width, PDFNumber)?.asNumber();
  return width && width > 0 ? width : DEFAULT_DIMENSION_STYLE.strokeWidth;
}

function textOf(annot: PDFDict): string {
  const value = annot.lookup(KEYS.contents);
  return value instanceof PDFString || value instanceof PDFHexString ? value.decodeText() : "";
}

const num = (value: number) => String(Number(value.toFixed(4)));

/** A PDF string literal in WinAnsi, which Latin-1 matches for everything a measured value is written with. */
function literal(text: string): string {
  let out = "(";
  for (const char of text) {
    const code = char.codePointAt(0) ?? 63;
    if (char === "(" || char === ")" || char === "\\") out += `\\${char}`;
    else if (code >= 0x20 && code < 0x7f) out += char;
    else out += code < 0x100 ? `\\${code.toString(8).padStart(3, "0")}` : "?";
  }
  return `${out})`;
}

const move = ([a, b]: readonly [MarkupPoint, MarkupPoint]) => `${num(a.x)} ${num(a.y)} m ${num(b.x)} ${num(b.y)} l S `;

/** The drawing operators of a dimension, in the order Revu writes them: leaders, caption, dimension line, arrowheads. */
function content(geometry: DimensionGeometry, text: string, rgb: [number, number, number], width: number): string {
  const [r, g, b] = rgb.map(num);
  let ops = `${r} ${g} ${b} RG ${r} ${g} ${b} rg ${num(width)} w `;
  ops += geometry.leaders.map(move).join("");
  const { caption } = geometry;
  if (caption && text) {
    const origin = captionOrigin(caption, false);
    const cos = Math.cos(caption.angle);
    const sin = Math.sin(caption.angle);
    ops += `q ${num(cos)} ${num(sin)} ${num(-sin)} ${num(cos)} ${num(origin.x)} ${num(origin.y)} cm `;
    ops += `BT /${FONT_NAME} ${num(caption.height)} Tf ${literal(text)} Tj ET Q `;
  }
  ops += geometry.line.map(move).join("");
  for (const [tip, a, c] of geometry.arrows) {
    ops += `${num(a.x)} ${num(a.y)} m ${num(tip.x)} ${num(tip.y)} l ${num(c.x)} ${num(c.y)} l b `;
  }
  return ops;
}

const fonts = new WeakMap<PDFDocument, PDFRef>();

function helvetica(doc: PDFDocument): PDFRef {
  let font = fonts.get(doc);
  if (!font) {
    font = doc.context.register(
      doc.context.obj({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica", Encoding: "WinAnsiEncoding" }),
    );
    fonts.set(doc, font);
  }
  return font;
}

/**
 * Makes a Line annotation of ours read as a Length in Bluebeam and Acrobat: the leader keys
 * (`/LL`, `/LLE`, `/Cap`, `/CP`), `/Rect` fitted around everything drawn, and an appearance stream
 * laid out the way Revu lays out its own, so the file looks the same wherever it is opened. The
 * plugin's appearance for a line only knows the line and its endings: arrowheads sized by line
 * width with no leaders or value.
 *
 * Does nothing to an annotation without a usable `/L`. The caption is the value kept in
 * `custom.markup.measured`, which a rescale keeps current, falling back to `/Contents`.
 */
export function writeLengthDimension(doc: PDFDocument, annot: PDFDict, markup: MarkupCustom, turns = 0): boolean {
  const points = numbers(annot.lookupMaybe(KEYS.linePoints, PDFArray));
  if (points.length < 4) return false;
  const style: DimensionStyle = {
    ...DEFAULT_DIMENSION_STYLE,
    leader: markup.leader ?? DEFAULT_DIMENSION_STYLE.leader,
    extension: markup.extension ?? DEFAULT_DIMENSION_STYLE.extension,
    caption: markup.caption ?? DEFAULT_DIMENSION_STYLE.caption,
    strokeWidth: widthOf(annot),
  };
  const text = markup.measured ?? textOf(annot);
  const geometry = dimensionGeometry({ x: points[0], y: points[1] }, { x: points[2], y: points[3] }, style, text, false, turns);
  if (!geometry) return false;

  const { left, top: low, right, bottom: high } = geometry.bounds;
  const box = [left, low, right, high];
  const rgb = rgbOf(annot);
  annot.set(KEYS.leaderLength, PDFNumber.of(style.leader));
  annot.set(KEYS.leaderExtension, PDFNumber.of(style.extension));
  annot.set(KEYS.caption, style.caption === "none" ? PDFBool.False : PDFBool.True);
  if (style.caption === "top") annot.set(KEYS.captionPosition, PDFName.of("Top"));
  else annot.delete(KEYS.captionPosition);
  annot.set(KEYS.lineEndings, doc.context.obj([PDFName.of("ClosedArrow"), PDFName.of("ClosedArrow")]));
  annot.set(KEYS.interiorColor, doc.context.obj(rgb));
  annot.set(KEYS.rect, doc.context.obj(box));

  const form = doc.context.stream(content(geometry, text, rgb, style.strokeWidth), {
    Type: "XObject",
    Subtype: "Form",
    FormType: 1,
    BBox: box,
    Resources: { Font: { [FONT_NAME]: helvetica(doc) } },
  });
  annot.set(KEYS.appearance, doc.context.obj({ N: doc.context.register(form) }));
  return true;
}
