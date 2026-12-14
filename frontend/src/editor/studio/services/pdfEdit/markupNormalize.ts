import {
  decodePDFRawStream,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFRef,
  PDFString,
} from "@cantoo/pdf-lib";
import type { CaptionExtras, FileMarkupExtras, TextBoxExtras } from "@editor/services/markups/fileMarkupExtras";
import { isStyled, normaliseColour, parseRichHtml, plainOf, type RichParagraph } from "@editor/services/markups/richText";
import {
  IDENTITY,
  multiply,
  parseAppearanceVectors,
  type Matrix,
  type VectorItem,
  type VectorText,
} from "@editor/services/pdfEdit/appearanceVectors";
import { familyOf, standardFontFor } from "@editor/services/pdfEdit/freeTextParts";

const KEY = (name: string) => PDFName.of(name);

/** A longer appearance is a drawing, not a text box or a value; it is not parsed. */
const MAX_STREAM_BYTES = 64 * 1024;
const DEFAULT_SIZE = 12;
const DEFAULT_LINE_HEIGHT = 1.15;
// Revu insets a box's text by its border alone, whatever margin its `/DS` declares.
const FILE_MARGIN = 0;

const TEXT_OBJECT = /\bBT\b[\s\S]*?\bET\b/g;
const PAINTS_AREA = /(?:^|\s)(?:f\*?|F|B\*?|b\*?|sh|Do)(?=\s|$)/;
const STROKES = /(?:^|\s)(?:S|s|B\*?|b\*?)(?=\s|$)/;

const DIMENSION_INTENTS = new Set(["PolygonDimension", "PolyLineDimension", "LineDimension"]);
const SHAPES = new Set(["Polygon", "Square", "Circle"]);

/** Whether an appearance content stream draws text and nothing that fills or stamps an area. */
export function drawsTextOnly(content: string): boolean {
  if (!/\bBT\b/.test(content)) return false;
  return !PAINTS_AREA.test(content.replace(TEXT_OBJECT, " "));
}

function numbers(dict: PDFDict, key: string): number[] {
  const array = dict.lookup(KEY(key));
  const result: number[] = [];
  if (!(array instanceof PDFArray)) return result;
  for (let i = 0; i < array.size(); i++) {
    const value = array.lookup(i);
    if (value instanceof PDFNumber) result.push(value.asNumber());
  }
  return result;
}

function numberOf(dict: PDFDict, key: string): number | null {
  const value = dict.lookup(KEY(key));
  return value instanceof PDFNumber ? value.asNumber() : null;
}

function textOf(dict: PDFDict, key: string): string {
  const value = dict.lookup(KEY(key));
  return value instanceof PDFString || value instanceof PDFHexString ? value.decodeText() : "";
}

function nameValue(dict: PDFDict, key: string): string {
  const value = dict.lookup(KEY(key));
  return value instanceof PDFName ? value.decodeText() : "";
}

interface Appearance {
  content: string;
  stream: PDFDict;
  /** Puts what the stream draws into points from the left and top of `/Rect`, y down. */
  toBox: Matrix;
}

/**
 * The matrix every viewer applies to an appearance (its `/Matrix`, then the fit of the transformed
 * `/BBox` to `/Rect`), followed by a flip to y down from the rectangle's left and top.
 */
export function toBoxMatrix(stream: PDFDict, rect: number[]): Matrix {
  const [rx0, ry0, rx1, ry1] = rect;
  const own = numbers(stream, "Matrix");
  const matrix: Matrix = own.length >= 6 ? (own.slice(0, 6) as Matrix) : IDENTITY;
  const box = numbers(stream, "BBox");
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

function appearanceOf(annot: PDFDict, rect: number[]): Appearance | null {
  const ap = annot.lookup(KEY("AP"));
  const stream = ap instanceof PDFDict ? ap.lookup(KEY("N")) : null;
  if (!(stream instanceof PDFRawStream) || stream.getContentsSize() > MAX_STREAM_BYTES) return null;
  try {
    const content = new TextDecoder("latin1").decode(decodePDFRawStream(stream).decode());
    return { content, stream: stream.dict, toBox: toBoxMatrix(stream.dict, rect) };
  } catch {
    return null;
  }
}

/** The bounds of the filled or stroked rectangle of a callout's appearance: its text box. */
function textBoxOf(items: VectorItem[]): { left: number; top: number; right: number; bottom: number } | null {
  let best: {
    left: number;
    top: number;
    right: number;
    bottom: number;
    area: number;
  } | null = null;
  for (const item of items) {
    if (item.kind !== "path" || !item.d.endsWith("Z") || item.d.includes("C")) continue;
    const values = (item.d.match(/-?\d*\.?\d+(?:e[-+]?\d+)?/g) ?? []).map(Number);
    // Four corners; an arrowhead has three.
    if (values.length !== 8) continue;
    const xs = values.filter((_, i) => i % 2 === 0);
    const ys = values.filter((_, i) => i % 2 === 1);
    const found = {
      left: Math.min(...xs),
      top: Math.min(...ys),
      right: Math.max(...xs),
      bottom: Math.max(...ys),
    };
    const area = (found.right - found.left) * (found.bottom - found.top);
    if (!best || area > best.area) best = { ...found, area };
  }
  return best;
}

/**
 * Gives a callout without `/RD` one, so its text box can be told apart from its leader: from the
 * box its appearance draws, else one that ends where the callout line does.
 */
function addRectangleDifferences(doc: PDFDocument, annot: PDFDict, rect: number[], appearance: Appearance | null): boolean {
  if (numbers(annot, "RD").length === 4) return false;
  const line = numbers(annot, "CL");
  if (line.length < 4) return false;
  const [rx0, ry0, rx1, ry1] = rect;
  const width = rx1 - rx0;
  const height = ry1 - ry0;
  let box = appearance ? textBoxOf(parseAppearanceVectors(appearance.content, appearance.toBox)) : null;
  if (!box) {
    const x = line[line.length - 2] - rx0;
    const y = ry1 - line[line.length - 1];
    const left = x < width / 2 ? x : 0;
    const right = x < width / 2 ? width : x;
    const half = Math.min(height / 2, 40);
    box = {
      left,
      right,
      top: Math.max(0, y - half),
      bottom: Math.min(height, y + half),
    };
  }
  const clamp = (value: number) => Math.max(0, Math.round(value * 1000) / 1000);
  // File order is left, bottom, right, top, which the engine reads back by those names.
  annot.set(
    KEY("RD"),
    doc.context.obj([clamp(box.left), clamp(height - box.bottom), clamp(width - box.right), clamp(box.top)]),
  );
  return true;
}

interface DefaultStyle {
  size: number | null;
  align: number | null;
  lineHeight: number | null;
  /** Text colour, `#rrggbb`. */
  colour: string | null;
}

const points = (css: string, property: string): number | null => {
  const match = css.match(new RegExp(`(?:^|;)\\s*${property}\\s*:\\s*([\\d.]+)pt`, "i"));
  return match ? Number(match[1]) : null;
};

/** The `/DS` CSS a text box's defaults are written in. */
export function parseDefaultStyle(css: string): DefaultStyle {
  const shorthand = css.match(/(?:^|;)\s*font\s*:[^;]*?([\d.]+)pt/i);
  const align = css.match(/text-align\s*:\s*(left|center|right)/i)?.[1].toLowerCase();
  const colour = css.match(/(?:^|;)\s*color\s*:\s*(#[0-9a-f]{6})/i)?.[1];
  return {
    colour: colour ? colour.toLowerCase() : null,
    size: points(css, "font-size") ?? (shorthand ? Number(shorthand[1]) : null),
    align: align === "center" ? 1 : align === "right" ? 2 : align === "left" ? 0 : null,
    lineHeight: points(css, "line-height"),
  };
}

const squash = (text: string) => text.replace(/\s+/g, "");

/**
 * `plain` with each character styled as the same character of `styled`, which breaks its lines in
 * its own way (`/Contents` is what other viewers lay out).
 */
export function restyle(plain: string, styled: RichParagraph[]): RichParagraph[] {
  const styles = styled.flat().flatMap(({ text, ...style }) => [...squash(text)].map(() => style));
  let next = 0;
  let style = styles[0] ?? {};
  return plain.split("\n").map((line) => {
    const runs: { text: string; style: typeof style }[] = [];
    for (const char of line) {
      if (squash(char)) style = styles[next++] ?? style;
      const last = runs[runs.length - 1];
      if (last?.style === style) last.text += char;
      else runs.push({ text: char, style });
    }
    return runs.map((run) => ({ ...run.style, text: run.text }));
  });
}

interface DefaultAppearance {
  colour: string;
  font: string;
  size: number | null;
}

function splitDefaultAppearance(da: string): DefaultAppearance {
  const tf = da.match(/\/(\S+)\s+([\d.]+)\s+Tf/);
  const colour = da.match(/(?:[\d.]+\s+){3}rg\b|[\d.]+\s+g\b|(?:[\d.]+\s+){4}k\b/)?.[0] ?? "0 0 0 rg";
  return { colour, font: tf?.[1] ?? "Helv", size: tf ? Number(tf[2]) : null };
}

function hexOfDefault(colour: string): string {
  const values = colour.trim().split(/\s+/).slice(0, -1).map(Number);
  const [r, g, b] = values.length === 3 ? values : values.length === 1 ? [values[0], values[0], values[0]] : [0, 0, 0];
  return normaliseColour(`rgb(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)})`) ?? "#000000";
}

/**
 * The font name to write in `/DA` for a box whose appearance draws all its text bold or italic
 * while `/DA` does not say so, else the one `/DA` has.
 */
function drawnFont(font: string, appearance: Appearance | null): string {
  if (!appearance) return font;
  const resources = appearance.stream.lookup(KEY("Resources"));
  const fonts = resources instanceof PDFDict ? resources.lookup(KEY("Font")) : undefined;
  if (!(fonts instanceof PDFDict)) return font;
  const bases = [...appearance.content.matchAll(/\/(\S+)\s+[\d.]+\s+Tf/g)].map((match) => {
    const used = fonts.lookup(KEY(match[1]));
    return used instanceof PDFDict ? nameValue(used, "BaseFont") : "";
  });
  const all = (face: RegExp) => bases.length > 0 && bases.every((base) => face.test(base));
  const bold = all(/Bold/);
  const italic = all(/Oblique|Italic/);
  if (!bold && !italic) return font;
  return standardFontFor(`${familyOf(font)} ${bold ? "bold" : ""} ${italic ? "italic" : ""}`).key;
}

/**
 * Puts the font size and alignment Revu keeps in `/DS` and `/RC` into `/DA` and `/Q`, which are
 * what the engine reads (Revu writes `/DA` with a stand-in size, or none), and returns what else
 * the drawing needs.
 */
function readTextStyle(
  annot: PDFDict,
  appearance: Appearance | null,
): {
  text: TextBoxExtras;
  changed: boolean;
} {
  const ds = parseDefaultStyle(textOf(annot, "DS"));
  const rc = textOf(annot, "RC");
  const da = splitDefaultAppearance(textOf(annot, "DA"));
  const rcSize = rc
    ? (parseRichHtml(rc)
        .flat()
        .find((run) => run.size !== undefined)?.size ?? null)
    : null;
  const size = rcSize ?? ds.size ?? da.size ?? DEFAULT_SIZE;
  const fontSize = size > 0 ? size : DEFAULT_SIZE;
  let changed = false;
  const font = rc ? da.font : drawnFont(da.font, appearance);
  if (da.size === null || Math.abs(da.size - fontSize) > 0.01 || font !== da.font) {
    annot.set(KEY("DA"), PDFString.of(`${da.colour.trim()} /${font} ${fontSize} Tf`));
    changed = true;
  }
  if (!annot.has(KEY("Q")) && ds.align) {
    annot.set(KEY("Q"), PDFNumber.of(ds.align));
    changed = true;
  }

  const plain = textOf(annot, "Contents").replace(/\r\n?/g, "\n");
  // Revu's `/DA` colour is the border and leader; the engine reads a different text colour from `/TextColor`.
  const borderColour = hexOfDefault(da.colour);
  const base = { size: fontSize, colour: ds.colour ?? borderColour };
  if (ds.colour && ds.colour !== borderColour && !annot.has(KEY("TextColor"))) {
    const value = parseInt(ds.colour.slice(1), 16);
    annot.set(KEY("TextColor"), annot.context.obj([value >> 16, (value >> 8) & 255, value & 255].map((c) => c / 255)));
    changed = true;
  }
  let runs: RichParagraph[] | null = null;
  if (rc) {
    const parsed = parseRichHtml(rc, { ...base, family: "Helvetica" });
    if (isStyled(parsed) && squash(plainOf(parsed)) === squash(plain)) runs = restyle(plain, parsed);
  }
  const turn = (((numberOf(annot, "Rotate") ?? 0) % 360) + 360) % 360;
  const text: TextBoxExtras = {
    turn,
    margin: FILE_MARGIN,
    lineHeight: ds.lineHeight ? ds.lineHeight / fontSize : DEFAULT_LINE_HEIGHT,
    runs,
    plain,
    base,
  };
  return { text, changed };
}

/** A box that paints no background elsewhere must not be filled with `/C` here. */
function dropUnpaintedFill(doc: PDFDocument, annot: PDFDict, appearance: Appearance | null): boolean {
  if (!appearance || !annot.has(KEY("C")) || numbers(annot, "C").length === 0) return false;
  if (!drawsTextOnly(appearance.content)) return false;
  annot.delete(KEY("C"));
  if (!STROKES.test(appearance.content.replace(TEXT_OBJECT, " "))) annot.set(KEY("BS"), doc.context.obj({ W: 0 }));
  return true;
}

/** The measured points of a dimension in points from the left and top of its `/Rect`. */
function geometryKey(annot: PDFDict, rect: number[]): string {
  const vertices = numbers(annot, "Vertices");
  const path = vertices.length > 0 ? vertices : numbers(annot, "L");
  return path.map((value, i) => Math.round(i % 2 === 0 ? value - rect[0] : rect[3] - value)).join(" ");
}

function captionOf(annot: PDFDict, rect: number[]): CaptionExtras | null {
  if (!DIMENSION_INTENTS.has(nameValue(annot, "IT"))) return null;
  // Our own measurements carry their value as a label of this app's.
  if (textOf(annot, "EPDFCustom").includes('"markup"')) return null;
  const appearance = appearanceOf(annot, rect);
  if (!appearance) return null;
  const runs = parseAppearanceVectors(appearance.content, appearance.toBox).filter(
    (item): item is VectorText => item.kind === "text",
  );
  return runs.length > 0 ? { runs, geometry: geometryKey(annot, rect) } : null;
}

/**
 * A picture Revu holds in a shape (`/IT /SquareImage`) exists only in its appearance, which a
 * shape loses when it is drawn from its geometry or resized. A stamp keeps it, provided the
 * drawing is one form placed with `cm` in a box at the origin: the engine rescales a stamp by the
 * bounds of its objects, which miss a form's own `/Matrix`, and overwrites a `/BBox` that the
 * resized `/Rect` contains. It also needs a `/Name`, or the engine empties the drawing naming it.
 */
function imageShapeToStamp(doc: PDFDocument, annot: PDFDict, subtype: string): boolean {
  if (!SHAPES.has(subtype) || !nameValue(annot, "IT").endsWith("Image")) return false;
  const ref = annot.lookupMaybe(KEY("AP"), PDFDict)?.get(KEY("N"));
  if (!(ref instanceof PDFRef)) return false;
  const form = doc.context.lookup(ref);
  if (!(form instanceof PDFRawStream)) return false;
  const [left, bottom, right, top] = numbers(form.dict, "BBox");
  if (top === undefined) return false;
  const matrix = numbers(form.dict, "Matrix");
  const [a, b, c, d, e, f] = matrix.length === 6 ? matrix : [1, 0, 0, 1, 0, 0];
  const xs = [a * left + c * bottom, a * right + c * bottom, a * left + c * top, a * right + c * top].map((v) => v + e);
  const ys = [b * left + d * bottom, b * right + d * bottom, b * left + d * top, b * right + d * top].map((v) => v + f);
  form.dict.delete(KEY("Matrix"));
  const wrapper = doc.context.stream(`q ${[a, b, c, d, e, f].join(" ")} cm /F Do Q`, {
    Type: "XObject",
    Subtype: "Form",
    BBox: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
    Resources: { XObject: { F: ref } },
  });
  annot.set(KEY("AP"), doc.context.obj({ N: doc.context.register(wrapper) }));
  annot.set(KEY("Subtype"), PDFName.of("Stamp"));
  annot.set(KEY("Name"), PDFName.of("Image"));
  for (const key of ["IT", "RD", "IC", "C", "BS", "BE"]) annot.delete(KEY(key));
  return true;
}

export interface NormalizedMarkups {
  /** Keyed by `/NM`. */
  extras: Map<string, FileMarkupExtras>;
  /** The document was changed and must be the bytes the viewer opens. */
  changed: boolean;
}

/**
 * Brings the markups of other programs into the shape the annotation engine reads, and notes what
 * it has no field for. An annotation that needs a note and has no `/NM` is given one here (not in
 * `taken`, the names in use, which grows), since the engine would invent one this cannot know.
 */
export function normalizeMarkups(doc: PDFDocument, taken: Set<string>): NormalizedMarkups {
  const extras = new Map<string, FileMarkupExtras>();
  let changed = false;
  doc.getPages().forEach((page, pageIndex) => {
    const annots = page.node.Annots();
    for (let i = 0; annots && i < annots.size(); i++) {
      const annot = annots.lookupMaybe(i, PDFDict);
      if (!annot) continue;
      const subtype = nameValue(annot, "Subtype");
      const rect = numbers(annot, "Rect");
      if (rect.length < 4) continue;
      if (imageShapeToStamp(doc, annot, subtype)) {
        changed = true;
        continue;
      }
      // The engine empties the drawing of a stamp it has to name when resizing it.
      if (subtype === "Stamp" && !annot.has(KEY("Name"))) {
        annot.set(KEY("Name"), PDFName.of("Image"));
        changed = true;
      }
      const found: FileMarkupExtras = {};

      if (subtype === "FreeText") {
        const callout = nameValue(annot, "IT") === "FreeTextCallout";
        // `/CL` means nothing without the callout intent, and other viewers ignore it.
        if (!callout && annot.has(KEY("CL"))) {
          annot.delete(KEY("CL"));
          changed = true;
        }
        const appearance = appearanceOf(annot, rect);
        if (callout && addRectangleDifferences(doc, annot, rect, appearance)) changed = true;
        if (!callout && dropUnpaintedFill(doc, annot, appearance)) changed = true;
        const style = readTextStyle(annot, appearance);
        found.text = style.text;
        if (style.changed) changed = true;
      }
      const fillOpacity = SHAPES.has(subtype) ? numberOf(annot, "FillOpacity") : null;
      if (fillOpacity !== null && fillOpacity >= 0 && fillOpacity < 1) found.fillOpacity = fillOpacity;
      const caption = captionOf(annot, rect);
      if (caption) found.caption = caption;

      if (!found.text && found.fillOpacity === undefined && !found.caption) continue;
      let name = textOf(annot, "NM");
      if (!name) {
        name = `markup-p${pageIndex}-${i}`;
        for (let n = 2; taken.has(name); n++) name = `markup-p${pageIndex}-${i}-${n}`;
        taken.add(name);
        annot.set(KEY("NM"), PDFString.of(name));
        changed = true;
      }
      extras.set(name, found);
    }
  });
  return { extras, changed };
}
