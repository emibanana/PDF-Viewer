import { PDFDict, PDFDocument, PDFHexString, PDFName, PDFString } from "@cantoo/pdf-lib";

const NM = PDFName.of("NM");

/** Past this the extra parse costs more than the repair is worth; such files open as they are. */
const MAX_BYTES = 64 * 1024 * 1024;

function nameOf(annotation: PDFDict): string | null {
  const value = annotation.lookupMaybe(NM, PDFString, PDFHexString);
  return value ? value.decodeText() : null;
}

/**
 * The viewer's annotation plugin keys every annotation of a document by its `/NM`, but the PDF spec
 * only makes `/NM` unique within a page, and generators such as PyMuPDF number from zero on every
 * page. With repeated names the later page's annotations replace the earlier pages' ones, so a page
 * draws other pages' annotations, in their places and at their sizes.
 *
 * Renames the repeats (`fitz-A3` on page 2 becomes `fitz-A3-p2`) and returns the rewritten bytes.
 * Returns `bytes` itself when every name is already unique, or when the file cannot be parsed
 * (encrypted, damaged), so a normal file is parsed once and never rewritten.
 */
export async function ensureUniqueAnnotationNames(bytes: ArrayBuffer): Promise<ArrayBuffer> {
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
    if (repeats.length === 0) return bytes;
    for (const { annotation, name, pageIndex } of repeats) {
      let candidate = `${name}-p${pageIndex}`;
      for (let n = 2; taken.has(candidate); n++) candidate = `${name}-p${pageIndex}-${n}`;
      taken.add(candidate);
      annotation.set(NM, PDFString.of(candidate));
    }
    const saved = await doc.save();
    return saved.buffer.slice(saved.byteOffset, saved.byteOffset + saved.byteLength) as ArrayBuffer;
  } catch (error) {
    console.warn("[annotations] could not check annotation names", error);
    return bytes;
  }
}
