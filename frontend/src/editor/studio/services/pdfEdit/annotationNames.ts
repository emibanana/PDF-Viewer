import { PDFBool, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFString } from "@cantoo/pdf-lib";
import type { CalloutShape } from "@editor/services/markups/calloutShapes";
import type { DimensionExtras } from "@editor/services/markups/dimensionExtras";
import { readFlatCallouts } from "@editor/services/pdfEdit/calloutShapes";
import { readUnfilledTextBoxes } from "@editor/services/pdfEdit/unfilledTextBoxes";

const NM = PDFName.of("NM");
const SUBTYPE = PDFName.of("Subtype");
const INTENT = PDFName.of("IT");
const LEADER_LENGTH = PDFName.of("LL");
const LEADER_EXTENSION = PDFName.of("LLE");
const CAPTION = PDFName.of("Cap");
const CAPTION_POSITION = PDFName.of("CP");
const OWN_MARKUP = PDFName.of("EPDFCustom");

/** Past this the extra parse costs more than the repair is worth; such files open as they are. */
const MAX_BYTES = 64 * 1024 * 1024;

function numberOf(annotation: PDFDict, key: PDFName): number | null {
  const value = annotation.lookupMaybe(key, PDFNumber);
  return value ? value.asNumber() : null;
}

/**
 * How each `LineDimension` in the file is drawn: `/LL` and `/LLE` (how far its dimension line
 * sits from the measured points, and how far the leader lines run past it) and `/Cap`. The
 * annotation plugin keeps none of them, and the viewer needs them to draw a Revu or Acrobat
 * length where that program does. Keyed by `/NM`; dimensions without a name are skipped, and so
 * are our own (they carry `EPDFCustom`): a Length saved before the leader keys existed has no
 * `/Cap`, which would read as "no caption" instead of the defaults it was made with.
 */
export function readDimensionExtras(doc: PDFDocument): Map<string, DimensionExtras> {
  const result = new Map<string, DimensionExtras>();
  for (const page of doc.getPages()) {
    const annots = page.node.Annots();
    if (!annots) continue;
    for (let i = 0; i < annots.size(); i++) {
      const annotation = annots.lookupMaybe(i, PDFDict);
      const name = annotation && nameOf(annotation);
      if (!annotation || !name) continue;
      if (annotation.lookupMaybe(SUBTYPE, PDFName)?.decodeText() !== "Line") continue;
      if (annotation.lookupMaybe(INTENT, PDFName)?.decodeText() !== "LineDimension") continue;
      if (annotation.has(OWN_MARKUP)) continue;
      const showCaption = annotation.lookupMaybe(CAPTION, PDFBool)?.asBoolean() ?? false;
      const position = annotation.lookupMaybe(CAPTION_POSITION, PDFName)?.decodeText();
      result.set(name, {
        leader: numberOf(annotation, LEADER_LENGTH) ?? 0,
        extension: numberOf(annotation, LEADER_EXTENSION) ?? 0,
        caption: !showCaption ? "none" : position === "Top" ? "top" : "inline",
      });
    }
  }
  return result;
}

function nameOf(annotation: PDFDict): string | null {
  const value = annotation.lookupMaybe(NM, PDFString, PDFHexString);
  return value ? value.decodeText() : null;
}

/** What the viewer needs from the file beyond what the annotation plugin reads, keyed by `/NM`. */
export interface AnnotationExtras {
  dimensions: Map<string, DimensionExtras>;
  callouts: Map<string, CalloutShape>;
  /** Text boxes drawn without a background despite `/C`, to that colour. */
  unfilledTextBoxes: Map<string, string>;
  /** Each page's `/Rotate` in degrees. */
  rotations: number[];
}

/**
 * The viewer's annotation plugin keys every annotation of a document by its `/NM`, but the PDF spec
 * only makes `/NM` unique within a page, and generators such as PyMuPDF number from zero on every
 * page. With repeated names the later page's annotations replace the earlier pages' ones, so a page
 * draws other pages' annotations, in their places and at their sizes.
 *
 * Renames the repeats (`fitz-A3` on page 2 becomes `fitz-A3-p2`) and returns the rewritten bytes.
 * Also names the text boxes that need it (see `readUnfilledTextBoxes`).
 * Returns `bytes` itself when every name is already unique and none needed one, or when the file cannot be parsed
 * (encrypted, damaged), so a normal file is parsed once and never rewritten. `onRead` is given
 * the dimensions and callouts found in the same parse.
 */
export async function ensureUniqueAnnotationNames(
  bytes: ArrayBuffer,
  onRead?: (extras: AnnotationExtras) => void,
): Promise<ArrayBuffer> {
  if (bytes.byteLength > MAX_BYTES) return bytes;
  try {
    const doc = await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: false });
    const taken = new Set<string>();
    const repeats: Array<{ annotation: PDFDict; name: string; pageIndex: number }> = [];
    doc.getPages().forEach((page, pageIndex) => {
      const annots = page.node.Annots();
      if (!annots) return;
      for (let i = 0; i < annots.size(); i++) {
        const annotation = annots.lookupMaybe(i, PDFDict);
        const name = annotation && nameOf(annotation);
        if (!annotation || !name) continue;
        if (taken.has(name)) repeats.push({ annotation, name, pageIndex });
        else taken.add(name);
      }
    });
    for (const { annotation, name, pageIndex } of repeats) {
      let candidate = `${name}-p${pageIndex}`;
      for (let n = 2; taken.has(candidate); n++) candidate = `${name}-p${pageIndex}-${n}`;
      taken.add(candidate);
      annotation.set(NM, PDFString.of(candidate));
    }
    const unfilled = readUnfilledTextBoxes(doc, taken);
    if (onRead) {
      onRead({
        dimensions: readDimensionExtras(doc),
        callouts: readFlatCallouts(doc),
        unfilledTextBoxes: unfilled.boxes,
        rotations: doc.getPages().map((page) => page.getRotation().angle),
      });
    }
    if (repeats.length === 0 && !unfilled.named) return bytes;
    const saved = await doc.save();
    return saved.buffer.slice(saved.byteOffset, saved.byteOffset + saved.byteLength) as ArrayBuffer;
  } catch (error) {
    console.warn("[annotations] could not check annotation names", error);
    return bytes;
  }
}
