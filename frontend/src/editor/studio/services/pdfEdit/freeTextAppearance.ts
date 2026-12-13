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
  PDFStream,
  PDFString,
} from "@cantoo/pdf-lib";
import {
  currentRichText,
  isStyled,
  parseRichHtml,
  plainOf,
  richToXhtml,
  type RichBase,
  type RichParagraph,
} from "@editor/services/markups/richText";
import { textBoxCustomOf, type TextBoxCustom } from "@editor/services/markups/textBoxModel";
import {
  asciiLiteral,
  embedCached,
  embedVariants,
  FAMILY_NAMES,
  familyOf,
  n,
  paintPlain,
  paintRich,
  parseDefaultAppearance,
  readNumbers,
  readText,
  rgbToHex,
  standardFontFor,
  toWinAnsi,
  type BoxMetrics,
  type PaintedText,
} from "@editor/services/pdfEdit/freeTextParts";
import { layoutRich, type FontFor } from "@editor/services/pdfEdit/richTextLayout";
import { paintTextBox } from "@editor/services/pdfEdit/textBoxAppearance";

export { standardFontFor };

/**
 * The text-box (FreeText) annotations the viewer's engine writes have an empty appearance
 * stream, so any viewer that draws the stored appearance (Edge, Chrome, our own on reopen)
 * shows nothing, and viewers that fall back to the DA string pick their own font. This adds a
 * real appearance with the box's own font, size, colour and wrapped text.
 *
 * Boxes whose appearance has text are left alone, except ones with styled runs of our own (see
 * below). Standard fonts only (WinAnsi): characters outside it are drawn as "?", while `/Contents`
 * and `/RC` keep the real text.
 *
 * A box with styled runs (bold, italic, underline, strike, size, colour per run) gets them in
 * its appearance. The runs come from our own `/EPDFCustom` JSON, which outranks an appearance the
 * engine left behind and also writes `/RC` for other programs, or from an `/RC` another program
 * wrote on a box with no appearance text. Our runs only count while their plain text still equals
 * `/Contents`: text edited since (in the page, or by another program) wins and the stale runs and
 * `/RC` are dropped.
 *
 * A box edited here says so in `/EPDFCustom` (`textBox`) and is drawn whole by `paintTextBox`.
 */

const PAD = 2;
const FREE_TEXT = PDFName.of("FreeText");

function appearanceHasText(annot: PDFDict): boolean {
  const ap = annot.lookup(PDFName.of("AP"));
  if (!(ap instanceof PDFDict)) return false;
  const normal = ap.lookup(PDFName.of("N"));
  if (!(normal instanceof PDFStream)) return false;
  try {
    const bytes = normal instanceof PDFRawStream ? decodePDFRawStream(normal).decode() : normal.getContents();
    return /\b(Tj|TJ)\b/.test(new TextDecoder("latin1").decode(bytes));
  } catch {
    return true; // can't read it, so don't replace it
  }
}

interface OwnRich {
  /** The runs we saved, when they still match `/Contents`. */
  current: RichParagraph[] | null;
  /** We saved runs (or cleared them) and `/Contents` no longer matches: it was edited since. */
  stale: boolean;
}

function readOwnRich(annot: PDFDict): OwnRich {
  const none: OwnRich = { current: null, stale: false };
  const raw = readText(annot, "EPDFCustom");
  if (!raw) return none;
  try {
    const custom: unknown = JSON.parse(raw);
    const current = currentRichText(custom, readText(annot, "Contents"));
    const hadRuns = typeof custom === "object" && custom !== null && "richText" in custom;
    return { current, stale: current === null && hadRuns };
  } catch {
    return none;
  }
}

/** What `markupSync` noted on a box edited here; null for any other, and for one the engine turned itself. */
function editedTag(annot: PDFDict): TextBoxCustom | null {
  if (annot.has(PDFName.of("EPDFRotate"))) return null;
  const raw = readText(annot, "EPDFCustom");
  if (!raw) return null;
  try {
    return textBoxCustomOf(JSON.parse(raw));
  } catch {
    return null;
  }
}

function wrap(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const word of paragraph.split(" ")) {
      const candidate = line ? `${line} ${word}` : word;
      if (!line || font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        line = candidate;
      } else {
        lines.push(line);
        line = word;
      }
    }
    lines.push(line);
  }
  return lines;
}

const squash = (text: string) => text.replace(/\s+/g, " ").trim();

/**
 * Removes an `/RC` whose text is no longer the box's `/Contents`: after our runs went stale, it is
 * the copy we wrote from them. Returns whether it removed one.
 */
function dropStaleRc(annot: PDFDict): boolean {
  const rc = readText(annot, "RC");
  if (!rc || squash(plainOf(parseRichHtml(rc))) === squash(readText(annot, "Contents"))) return false;
  annot.delete(PDFName.of("RC"));
  return true;
}

/** The styled text of a box: our own saved runs first, else an `/RC` another program wrote. */
function readRichParagraphs(
  annot: PDFDict,
  base: RichBase,
  own: OwnRich,
): { paragraphs: RichParagraph[]; own: boolean } | null {
  if (own.current) return { paragraphs: own.current, own: true };
  const rc = readText(annot, "RC");
  if (!rc) return null;
  const paragraphs = parseRichHtml(rc, base);
  return isStyled(paragraphs) ? { paragraphs, own: false } : null;
}

async function rebuildAppearance(
  doc: PDFDocument,
  annot: PDFDict,
  fonts: Map<string, PDFFont>,
  own: OwnRich,
): Promise<boolean> {
  const contents = readText(annot, "Contents");
  const rect = readNumbers(annot, "Rect");
  if (rect.length < 4) return false;

  const da = parseDefaultAppearance(readText(annot, "DA"));
  const spec = standardFontFor(da.fontName);
  const font = await embedCached(doc, spec, fonts);
  const base: RichBase = { size: da.size, colour: rgbToHex(da.rgb), family: FAMILY_NAMES[familyOf(da.fontName)] };
  const rich = readRichParagraphs(annot, base, own);
  if (!contents.trim() && !rich) return false;

  const width = Math.abs(rect[2] - rect[0]);
  const height = Math.abs(rect[3] - rect[1]);
  const borderWidth = annot.lookup(PDFName.of("BS"));
  const border =
    borderWidth instanceof PDFDict ? ((borderWidth.lookup(PDFName.of("W")) as PDFNumber | undefined)?.asNumber() ?? 0) : 0;
  const pad = PAD + border;
  const align = (annot.lookup(PDFName.of("Q")) as PDFNumber | undefined)?.asNumber() ?? 0;
  const box: BoxMetrics = { width, height, pad, align };
  const maxWidth = Math.max(1, width - 2 * pad);

  let painted: PaintedText;
  if (rich) {
    const variants = await embedVariants(doc, da.fontName, fonts);
    const fontFor: FontFor = (bold, italic) => {
      const { key, font: variant } = variants.get(`${bold}${italic}`) as { key: string; font: PDFFont };
      return {
        key,
        font: {
          widthOfTextAtSize: (text, size) => variant.widthOfTextAtSize(text, size),
          ascentAtSize: (size) => variant.heightAtSize(size, { descender: false }),
        },
      };
    };
    const clean = rich.paragraphs.map((paragraph) => paragraph.map((run) => ({ ...run, text: toWinAnsi(run.text, font) })));
    const lines = layoutRich(clean, { size: da.size, colour: base.colour }, maxWidth, fontFor);
    painted = paintRich(lines, new Map([...variants.values()].map(({ key, font: variant }) => [key, variant])), box);
    if (rich.own) {
      annot.set(PDFName.of("RC"), asciiLiteral(richToXhtml(rich.paragraphs, base)));
      annot.set(PDFName.of("Contents"), PDFHexString.fromText(plainOf(rich.paragraphs)));
    }
  } else {
    painted = paintPlain(wrap(toWinAnsi(contents, font), font, da.size, maxWidth), font, spec, da, box);
  }

  const ops: string[] = ["q"];
  const background = readNumbers(annot, "C");
  if (background.length === 3 || background.length === 1) {
    const [r, g, b] = background.length === 3 ? background : [background[0], background[0], background[0]];
    ops.push(`${n(r)} ${n(g)} ${n(b)} rg 0 0 ${n(width)} ${n(height)} re f`);
  }
  ops.push(`0 0 ${n(width)} ${n(height)} re W n`, ...painted.ops, "Q");

  const opacity = (annot.lookup(PDFName.of("CA")) as PDFNumber | undefined)?.asNumber();
  const resources: Record<string, unknown> = {
    Font: Object.fromEntries([...painted.fonts].map(([key, embedded]) => [key, embedded.ref])),
  };
  if (opacity !== undefined && opacity < 1) {
    resources.ExtGState = { GS: { Type: "ExtGState", ca: opacity, CA: opacity } };
    ops[0] = "q /GS gs";
  }

  const { context } = doc;
  const stream = context.stream(ops.join("\n"), {
    Type: "XObject",
    Subtype: "Form",
    FormType: 1,
    BBox: [0, 0, width, height],
    Resources: resources as never,
  });
  const ref: PDFRef = context.register(stream);
  annot.set(PDFName.of("AP"), context.obj({ N: ref }));
  annot.set(PDFName.of("DA"), PDFString.of(`${da.rgb.map(n).join(" ")} rg /${spec.key} ${n(da.size)} Tf`));
  return true;
}

/** Makes the standard fonts named in the annotations' DA strings resolvable from the AcroForm. */
function registerDefaultResources(doc: PDFDocument, fonts: Map<string, PDFFont>) {
  const { context, catalog } = doc;
  let acroForm = catalog.lookup(PDFName.of("AcroForm"));
  if (!(acroForm instanceof PDFDict)) {
    acroForm = context.obj({});
    catalog.set(PDFName.of("AcroForm"), acroForm);
  }
  const form = acroForm as PDFDict;
  let resources = form.lookup(PDFName.of("DR"));
  if (!(resources instanceof PDFDict)) {
    resources = context.obj({});
    form.set(PDFName.of("DR"), resources);
  }
  let fontDict = (resources as PDFDict).lookup(PDFName.of("Font"));
  if (!(fontDict instanceof PDFDict)) {
    fontDict = context.obj({});
    (resources as PDFDict).set(PDFName.of("Font"), fontDict);
  }
  for (const [key, font] of fonts) {
    if (!(fontDict as PDFDict).has(PDFName.of(key))) (fontDict as PDFDict).set(PDFName.of(key), font.ref);
  }
}

function includesBytes(bytes: Uint8Array, needle: Uint8Array): boolean {
  outer: for (let i = 0; i <= bytes.length - needle.length; i++) {
    if (bytes[i] !== needle[0]) continue;
    for (let j = 1; j < needle.length; j++) {
      if (bytes[i + j] !== needle[j]) continue outer;
    }
    return true;
  }
  return false;
}

const FREE_TEXT_MARKER = new TextEncoder().encode("/FreeText");
const OBJECT_STREAM_MARKER = new TextEncoder().encode("/ObjStm");

/** Cheap pre-check, so files without text boxes are never reparsed. Object streams hide the marker. */
function mayContainFreeText(bytes: Uint8Array): boolean {
  return includesBytes(bytes, FREE_TEXT_MARKER) || includesBytes(bytes, OBJECT_STREAM_MARKER);
}

/**
 * Returns the PDF with a proper appearance on each text box that lacks one, or the same bytes
 * when there is nothing to fix. Never throws: a file this cannot read is returned as it was.
 */
export async function ensureFreeTextAppearances(bytes: Uint8Array): Promise<Uint8Array> {
  if (!mayContainFreeText(bytes)) return bytes;
  try {
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
    const fonts = new Map<string, PDFFont>();
    let changed = false;
    for (const page of doc.getPages()) {
      const annots = page.node.lookupMaybe(PDFName.of("Annots"), PDFArray);
      if (!annots) continue;
      for (let i = 0; i < annots.size(); i++) {
        const annot = annots.lookup(i);
        if (!(annot instanceof PDFDict)) continue;
        if (annot.lookup(PDFName.of("Subtype")) !== FREE_TEXT) continue;
        const own = readOwnRich(annot);
        if (own.stale && dropStaleRc(annot)) changed = true;
        const tag = editedTag(annot);
        if (tag) {
          if (await paintTextBox(doc, annot, fonts, own.current, tag)) changed = true;
          continue;
        }
        if (appearanceHasText(annot) && !own.current) continue;
        if (await rebuildAppearance(doc, annot, fonts, own)) changed = true;
      }
    }
    if (!changed) return bytes;
    registerDefaultResources(doc, fonts);
    return await doc.save();
  } catch (error) {
    console.warn("[freeText] could not add text appearances", error);
    return bytes;
  }
}
