import { PDFDict, PDFDocument, PDFFont, PDFName, PDFNumber, PDFString, PDFArray } from "@cantoo/pdf-lib";
import {
  parseRichHtml,
  plainOf,
  richToXhtml,
  isStyled,
  type RichBase,
  type RichParagraph,
} from "@editor/services/markups/richText";
import { arrowHead } from "@editor/services/markups/arrowHead";
import type { TextBoxCustom } from "@editor/services/markups/textBoxModel";
import {
  asciiLiteral,
  embedVariants,
  FAMILY_NAMES,
  familyOf,
  n,
  paintRich,
  parseDefaultAppearance,
  readNumbers,
  readText,
  rgbToHex,
  standardFontFor,
  toWinAnsi,
} from "@editor/services/pdfEdit/freeTextParts";
import { parseDefaultStyle, restyle } from "@editor/services/pdfEdit/markupNormalize";
import { layoutRich, LINE_HEIGHT, type FontFor } from "@editor/services/pdfEdit/richTextLayout";

const KEY = (name: string) => PDFName.of(name);
const DEFAULT_LINE_HEIGHT = 1.15;
/** The first baseline below the top of its line, per point of size: where browsers and Revu put it. */
const BASELINE = 0.91;
const ALIGN_NAMES = ["left", "center", "right"];

const squash = (text: string) => text.replace(/\s+/g, "");

const hexRgb = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

/** `/C` and friends as a `rg` or `RG` operand list; null when the box paints none. */
function colourOperands(values: number[]): string | null {
  if (values.length === 3) return values.map(n).join(" ");
  return values.length === 1 ? [values[0], values[0], values[0]].map(n).join(" ") : null;
}

function lineEndingOf(annot: PDFDict): string {
  const value = annot.lookup(KEY("LE"));
  const last = value instanceof PDFArray ? value.lookup(value.size() - 1) : value;
  return last instanceof PDFName ? last.decodeText() : "None";
}

function numberAt(annot: PDFDict, key: string): number | null {
  const value = annot.lookup(KEY(key));
  return value instanceof PDFNumber ? value.asNumber() : null;
}

/** The runs to draw and whether `/RC` has to be written again to say the same. */
function runsFor(
  annot: PDFDict,
  tag: TextBoxCustom,
  own: RichParagraph[] | null,
  contents: string,
  family: string,
  face: { bold?: true; italic?: true },
): { paragraphs: RichParagraph[]; rewrite: boolean } {
  if (own) return { paragraphs: own, rewrite: true };
  const style = parseDefaultStyle(readText(annot, "DS"));
  const sameSize = style.size === null || Math.abs(style.size - tag.size) < 0.01;
  const sameColour = !style.colour || style.colour === tag.colour.toLowerCase();
  const rc = readText(annot, "RC");
  if (rc) {
    const parsed = parseRichHtml(rc, {
      size: style.size ?? tag.size,
      colour: style.colour ?? tag.colour,
      family,
    });
    if (isStyled(parsed) && squash(plainOf(parsed)) === squash(contents)) {
      const paragraphs = restyle(contents, parsed).map((paragraph) =>
        paragraph.map(({ size, colour, ...run }) => ({
          ...run,
          ...(sameSize && { size }),
          ...(sameColour && { colour }),
        })),
      );
      return { paragraphs, rewrite: !sameSize || !sameColour };
    }
  }
  return {
    paragraphs: contents.split("\n").map((text) => (text ? [{ text, ...face }] : [])),
    rewrite: true,
  };
}

/**
 * Draws a text box or callout edited here the way the page showed it: background, border, leader
 * and arrowhead, and the text turned, padded and spaced as `TextBoxAnnotation` lays it out. `/DS`,
 * `/RC`, `/Rotate` and `/TextColor` are brought in step, so the program that made it reads the edit.
 * Returns false for a box without a usable rectangle.
 */
export async function paintTextBox(
  doc: PDFDocument,
  annot: PDFDict,
  fonts: Map<string, PDFFont>,
  own: RichParagraph[] | null,
  tag: TextBoxCustom,
): Promise<boolean> {
  const rect = readNumbers(annot, "Rect");
  if (rect.length < 4) return false;
  const [x0, y0, x1, y1] = rect;
  const width = Math.abs(x1 - x0);
  const height = Math.abs(y1 - y0);
  const rd = readNumbers(annot, "RD");
  const [left, bottom, right, top] = rd.length === 4 ? rd : [0, 0, 0, 0];
  const box = {
    x: left,
    y: bottom,
    width: width - left - right,
    height: height - bottom - top,
  };
  if (box.width <= 0 || box.height <= 0) return false;

  const da = parseDefaultAppearance(readText(annot, "DA"));
  const borderRgb = da.rgb.map(n).join(" ");
  const spec = standardFontFor(da.fontName);
  const family = FAMILY_NAMES[familyOf(da.fontName)];
  const bs = annot.lookup(KEY("BS"));
  const declared = bs instanceof PDFDict ? numberAt(bs, "W") : null;
  const callout = annot.lookup(KEY("IT")) === KEY("FreeTextCallout");
  const border = declared ?? (callout ? 1 : 0);
  const style = parseDefaultStyle(readText(annot, "DS"));
  const margin = tag.margin;
  const lineHeight = style.lineHeight && style.size ? style.lineHeight / style.size : DEFAULT_LINE_HEIGHT;
  const align = numberAt(annot, "Q") ?? 0;
  const contents = readText(annot, "Contents").replace(/\r\n?/g, "\n");
  const base: RichBase = {
    size: tag.size,
    colour: tag.colour.toLowerCase(),
    family,
  };
    const face = {
    ...(/Bold/.test(spec.font) && { bold: true as const }),
    ...(/Oblique|Italic/.test(spec.font) && { italic: true as const }),
  };
  const { paragraphs, rewrite } = runsFor(annot, tag, own, contents, family, face);

  const turned = ((tag.turn % 360) + 360) % 360;
  const sideways = turned % 180 === 90;
  const frame = {
    width: sideways ? box.height : box.width,
    height: sideways ? box.width : box.height,
  };
  const pad = border + margin;

  const variants = await embedVariants(doc, da.fontName, fonts);
  const plainFont = (variants.get("falsefalse") as { key: string; font: PDFFont }).font;
  const fontFor: FontFor = (bold, italic) => {
    const { key, font } = variants.get(`${bold}${italic}`) as {
      key: string;
      font: PDFFont;
    };
    return {
      key,
      font: {
        widthOfTextAtSize: (text, size) => font.widthOfTextAtSize(text, size),
        ascentAtSize: (size) => font.heightAtSize(size, { descender: false }),
      },
    };
  };
  const clean = paragraphs.map((paragraph) => paragraph.map((run) => ({ ...run, text: toWinAnsi(run.text, plainFont) })));
  const lines = layoutRich(clean, base, Math.max(1, frame.width - 2 * pad), fontFor).map((line) => {
    const tallest = line.height / LINE_HEIGHT;
    return {
      ...line,
      ascent: tallest * BASELINE,
      height: tallest * lineHeight,
    };
  });
  const used = lines.reduce((sum, line) => sum + line.height, 0);
  const spare = Math.max(0, frame.height - 2 * pad - used);
  const vertical = numberAt(annot, "EPDF:VerticalAlignment") ?? 0;
  const offset = vertical === 1 ? spare / 2 : vertical === 2 ? spare : 0;
  const text = paintRich(lines, new Map([...variants.values()].map(({ key, font }) => [key, font])), {
    width: frame.width,
    height: frame.height - offset,
    pad,
    align,
  });

  const ops: string[] = ["q"];
  const line = readNumbers(annot, "CL");
  if (callout && line.length >= 4) {
    const points = Array.from({ length: line.length / 2 }, (_, i) => ({
      x: line[i * 2] - x0,
      y: line[i * 2 + 1] - y0,
    }));
    const path = points.map((p, i) => `${n(p.x)} ${n(p.y)} ${i === 0 ? "m" : "l"}`).join(" ");
    const width = border || 1;
    ops.push(`${borderRgb} RG ${borderRgb} rg ${n(width)} w ${path} S`);
    const ending = lineEndingOf(annot);
    if (ending === "OpenArrow" || ending === "ClosedArrow") {
      const [a, tip, b] = arrowHead(points[0], points[1], width);
      ops.push(
        `${n(a.x)} ${n(a.y)} m ${n(tip.x)} ${n(tip.y)} l ${n(b.x)} ${n(b.y)} l ${ending === "ClosedArrow" ? "b" : "S"}`,
      );
    }
  }
  const fill = colourOperands(readNumbers(annot, "C"));
  if (fill) ops.push(`${fill} rg ${n(box.x)} ${n(box.y)} ${n(box.width)} ${n(box.height)} re f`);
  if (border > 0) {
    const inset = border / 2;
    ops.push(
      `${borderRgb} RG ${n(border)} w ${n(box.x + inset)} ${n(box.y + inset)} ${n(box.width - border)} ${n(box.height - border)} re S`,
    );
  }
  const angle = (turned * Math.PI) / 180;
  const cos = Math.round(Math.cos(angle) * 1e6) / 1e6;
  const sin = Math.round(Math.sin(angle) * 1e6) / 1e6;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const e = cx - (cos * frame.width) / 2 + (sin * frame.height) / 2;
  const f = cy - (sin * frame.width) / 2 - (cos * frame.height) / 2;
  ops.push(`q ${n(box.x)} ${n(box.y)} ${n(box.width)} ${n(box.height)} re W n`);
  ops.push(`${n(cos)} ${n(sin)} ${n(-sin)} ${n(cos)} ${n(e)} ${n(f)} cm`, ...text.ops, "Q", "Q");

  const resources: Record<string, unknown> = {
    Font: Object.fromEntries([...text.fonts].map(([key, embedded]) => [key, embedded.ref])),
  };
  const opacity = numberAt(annot, "CA");
  if (opacity !== null && opacity < 1) {
    resources.ExtGState = {
      GS: { Type: "ExtGState", ca: opacity, CA: opacity },
    };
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
  annot.set(KEY("AP"), context.obj({ N: context.register(stream) }));
  annot.set(KEY("DA"), PDFString.of(`${borderRgb} rg /${spec.key} ${n(tag.size)} Tf`));
  annot.set(
    KEY("DS"),
    PDFString.of(
      `font: ${family} ${n(tag.size)}pt; text-align:${ALIGN_NAMES[align] ?? "left"}; margin:${n(margin)}pt; line-height:${n(lineHeight * tag.size)}pt; color:${base.colour}`,
    ),
  );
  if (rewrite) annot.set(KEY("RC"), asciiLiteral(richToXhtml(paragraphs, base)));
  if (turned) annot.set(KEY("Rotate"), PDFNumber.of(turned));
  else annot.delete(KEY("Rotate"));
  if (base.colour === rgbToHex(da.rgb)) annot.delete(KEY("TextColor"));
  else annot.set(KEY("TextColor"), context.obj(hexRgb(base.colour)));
  return true;
}
