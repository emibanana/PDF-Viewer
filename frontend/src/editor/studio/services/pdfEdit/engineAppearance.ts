import {
  decodePDFRawStream,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFFont,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFRef,
  PDFString,
  StandardFonts,
} from "@cantoo/pdf-lib";
import type { CloudSize } from "@editor/services/markups/cloudModel";
import type { Matrix, VectorText } from "@editor/services/pdfEdit/appearanceVectors";
import { hexToRgb, n, readNumbers, readText, toWinAnsi } from "@editor/services/pdfEdit/freeTextParts";
import { toBoxMatrix } from "@editor/services/pdfEdit/markupNormalize";

const KEY = (name: string) => PDFName.of(name);
const CAPTION_FONT = "HvCap";
/**
 * A literal or hex string (kept as it is: hex digits read like exponents), or a number in exponent
 * form, which PDF has no syntax for.
 */
const STRING_OR_EXPONENT = /\((?:\\[\s\S]|[^\\()])*\)|<[0-9A-Fa-f\s]*>|(?<![\w./])-?(?:\d+\.?\d*|\.\d+)[eE][-+]?\d+(?![\w.])/g;

function inverse([a, b, c, d, e, f]: Matrix): Matrix {
  const det = a * d - b * c;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}

const apply = ([a, b, c, d, e, f]: Matrix, x: number, y: number) => [a * x + c * y + e, b * x + d * y + f];

function bounds(points: number[][]): number[] {
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/** What `markupSync` noted on a markup for this pass. */
function customOf(annot: PDFDict): { caption?: unknown; cloud?: Partial<CloudSize> } {
  const value = annot.lookup(KEY("EPDFCustom"));
  if (!(value instanceof PDFString || value instanceof PDFHexString)) return {};
  try {
    return (JSON.parse(readText(annot, "EPDFCustom")) as object | null) ?? {};
  } catch {
    return {};
  }
}

/** The value noted on another program's measurement edited here. */
function captionOf(annot: PDFDict): VectorText[] {
  const runs = customOf(annot).caption;
  return Array.isArray(runs) ? (runs as VectorText[]) : [];
}

/**
 * Puts a cloud's own `/BE /I` back once the engine has drawn it at the size `cloudSizeWrite` gave
 * it, so other programs read the value they wrote. An intensity the user has since picked stays.
 */
function restoreCloudIntensity(annot: PDFDict): boolean {
  const effect = annot.lookup(KEY("BE"));
  const intensity = effect instanceof PDFDict ? effect.lookup(KEY("I")) : undefined;
  const size = customOf(annot).cloud;
  if (!(effect instanceof PDFDict) || !(intensity instanceof PDFNumber) || !size?.file || !size.drawn) return false;
  if (size.file === size.drawn || Math.abs(intensity.asNumber() - size.drawn) > 0.01) return false;
  effect.set(KEY("I"), PDFNumber.of(size.file));
  return true;
}

/** Draws `runs` over the appearance, growing `/BBox` and `/Rect` together so none is clipped. */
function drawCaption(
  annot: PDFDict,
  form: PDFDict,
  content: string,
  runs: VectorText[],
  font: PDFFont,
): string {
  const rect = readNumbers(annot, "Rect");
  const toBox = toBoxMatrix(form, rect);
  const toForm = inverse(toBox);
  const [x0, y0, x1, y1] = rect;
  const corners = [
    [0, 0],
    [x1 - x0, y1 - y0],
  ];
  const ops = ["q", content, "Q", "q", `${toForm.map(n).join(" ")} cm`, "BT"];
  for (const run of runs) {
    const text = toWinAnsi(run.text, font);
    const width = font.widthOfTextAtSize(text, run.size);
    for (const x of [0, width]) {
      for (const y of [-0.25 * run.size, 0.8 * run.size]) corners.push(apply(run.matrix, x, y));
    }
    ops.push(`/${CAPTION_FONT} ${n(run.size)} Tf`, `${hexToRgb(run.fill).map(n).join(" ")} rg`);
    ops.push(`${run.matrix.map(n).join(" ")} Tm ${font.encodeText(text).toString()} Tj`);
  }
  ops.push("ET", "Q");
  const [left, top, right, bottom] = bounds(corners);
  const context = annot.context;
  const all = [
    [left, top],
    [right, top],
    [right, bottom],
    [left, bottom],
  ];
  form.set(KEY("BBox"), context.obj(bounds(all.map(([x, y]) => apply(toForm, x, y)))));
  annot.set(KEY("Rect"), context.obj([x0 + left, y1 - bottom, x0 + right, y1 - top]));
  const resources = form.lookup(KEY("Resources"));
  const next = resources instanceof PDFDict ? resources.clone(context) : context.obj({});
  const fonts = next.lookup(KEY("Font"));
  const nextFonts = fonts instanceof PDFDict ? fonts.clone(context) : context.obj({});
  nextFonts.set(KEY(CAPTION_FONT), font.ref);
  next.set(KEY("Font"), nextFonts);
  form.set(KEY("Resources"), next);
  return ops.join("\n");
}

/**
 * Makes good what the engine writes when it redraws a markup: numbers in exponent form, which
 * other viewers cannot read (arrowheads vanish), another program's measurement value, which it
 * leaves out, and a cloud's borrowed intensity. Run after any step that replaces an appearance. Returns the same bytes when there is
 * nothing to do, or the file cannot be read.
 */
export async function ensureEngineAppearances(bytes: Uint8Array): Promise<Uint8Array> {
  const source = new TextDecoder("latin1").decode(bytes);
  if (!source.includes("/Annots") && !source.includes("/ObjStm")) return bytes;
  try {
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
    let font: PDFFont | null = null;
    let changed = false;
    for (const page of doc.getPages()) {
      const annots = page.node.lookupMaybe(KEY("Annots"), PDFArray);
      for (let i = 0; annots && i < annots.size(); i++) {
        const annot = annots.lookup(i);
        if (!(annot instanceof PDFDict)) continue;
        if (restoreCloudIntensity(annot)) changed = true;
        const ap = annot.lookup(KEY("AP"));
        const ref = ap instanceof PDFDict ? ap.get(KEY("N")) : undefined;
        const stream = ref instanceof PDFRef ? doc.context.lookup(ref) : undefined;
        if (!(ref instanceof PDFRef) || !(stream instanceof PDFRawStream)) continue;
        let content: string;
        try {
          content = new TextDecoder("latin1").decode(decodePDFRawStream(stream).decode());
        } catch {
          continue;
        }
        let next = content.replace(STRING_OR_EXPONENT, (match) =>
          match.startsWith("(") || match.startsWith("<") ? match : n(Number(match)),
        );
        const dict = stream.dict.clone(doc.context);
        const runs = captionOf(annot);
        if (runs.length > 0 && !/\bBT\b/.test(next) && readNumbers(annot, "Rect").length === 4) {
          font ??= await doc.embedFont(StandardFonts.Helvetica);
          next = drawCaption(annot, dict, next, runs, font);
        }
        if (next === content) continue;
        const entries = dict
          .entries()
          .filter(([key]) => !["Filter", "DecodeParms", "Length"].includes(key.decodeText()));
        doc.context.assign(
          ref,
          doc.context.flateStream(
            Uint8Array.from(next, (c) => c.charCodeAt(0)),
            Object.fromEntries(entries.map(([key, value]) => [key.decodeText(), value])),
          ),
        );
        changed = true;
      }
    }
    return changed ? await doc.save() : bytes;
  } catch (error) {
    console.warn("[engineAppearance] could not repair redrawn markups", error);
    return bytes;
  }
}
