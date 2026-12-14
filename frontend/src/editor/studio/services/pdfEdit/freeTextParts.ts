import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFFont,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFString,
  StandardFonts,
} from "@cantoo/pdf-lib";
import { LINE_HEIGHT, type Line } from "@editor/services/pdfEdit/richTextLayout";

/** What writing a text box's appearance needs, whichever way it is laid out. */

export type FontSpec = { font: StandardFonts; key: string };

const SHORT_NAMES = new Map<string, StandardFonts>([
  ["Helv", StandardFonts.Helvetica],
  ["HeBo", StandardFonts.HelveticaBold],
  ["HeOb", StandardFonts.HelveticaOblique],
  ["HeBO", StandardFonts.HelveticaBoldOblique],
  ["Cour", StandardFonts.Courier],
  ["CoBo", StandardFonts.CourierBold],
  ["CoOb", StandardFonts.CourierOblique],
  ["CoBO", StandardFonts.CourierBoldOblique],
  ["TiRo", StandardFonts.TimesRoman],
  ["TiBo", StandardFonts.TimesRomanBold],
  ["TiIt", StandardFonts.TimesRomanItalic],
  ["TiBI", StandardFonts.TimesRomanBoldItalic],
]);

/** Maps the font name in a DA string (e.g. FXF_Helvetica_Bold, Helv, TiRo) to a standard font. */
export function standardFontFor(name: string): FontSpec {
  // The engine's short names differ only by case ("HeBo" bold, "HeBO" bold oblique).
  const short = SHORT_NAMES.get(name);
  if (short) return { font: short, key: name };
  const n = name.toLowerCase();
  const bold = /bold|bd/.test(n);
  const italic = /oblique|italic|it\b/.test(n);
  if (/cour/.test(n)) {
    if (bold && italic) return { font: StandardFonts.CourierBoldOblique, key: "CoBO" };
    if (bold) return { font: StandardFonts.CourierBold, key: "CoBo" };
    if (italic) return { font: StandardFonts.CourierOblique, key: "CoOb" };
    return { font: StandardFonts.Courier, key: "Cour" };
  }
  if (/times|tiro|roman/.test(n)) {
    if (bold && italic) return { font: StandardFonts.TimesRomanBoldItalic, key: "TiBI" };
    if (bold) return { font: StandardFonts.TimesRomanBold, key: "TiBo" };
    if (italic) return { font: StandardFonts.TimesRomanItalic, key: "TiIt" };
    return { font: StandardFonts.TimesRoman, key: "TiRo" };
  }
  if (bold && italic) return { font: StandardFonts.HelveticaBoldOblique, key: "HeBO" };
  if (bold) return { font: StandardFonts.HelveticaBold, key: "HeBo" };
  if (italic) return { font: StandardFonts.HelveticaOblique, key: "HeOb" };
  return { font: StandardFonts.Helvetica, key: "Helv" };
}

export interface DefaultAppearance {
  fontName: string;
  size: number;
  rgb: [number, number, number];
}

export function parseDefaultAppearance(da: string): DefaultAppearance {
  const num = "(-?[\\d.]+)";
  let rgb: [number, number, number] = [0, 0, 0];
  const rg = da.match(new RegExp(`${num}\\s+${num}\\s+${num}\\s+rg`));
  const g = da.match(new RegExp(`${num}\\s+g\\b`));
  const k = da.match(new RegExp(`${num}\\s+${num}\\s+${num}\\s+${num}\\s+k\\b`));
  if (rg) rgb = [Number(rg[1]), Number(rg[2]), Number(rg[3])];
  else if (g) rgb = [Number(g[1]), Number(g[1]), Number(g[1])];
  else if (k) {
    const [c, m, y, key] = [k[1], k[2], k[3], k[4]].map(Number);
    rgb = [(1 - c) * (1 - key), (1 - m) * (1 - key), (1 - y) * (1 - key)];
  }
  const tf = da.match(new RegExp(`/(\\S+)\\s+${num}\\s+Tf`));
  const size = tf ? Number(tf[2]) : 12;
  return {
    fontName: tf ? tf[1] : "Helv",
    size: size > 0 ? size : 12,
    rgb,
  };
}

export const n = (value: number) => (Math.round(value * 1000) / 1000).toString();

export function readText(dict: PDFDict, key: string): string {
  const value = dict.lookup(PDFName.of(key));
  if (value instanceof PDFString || value instanceof PDFHexString) return value.decodeText();
  return "";
}

export function readNumbers(dict: PDFDict, key: string): number[] {
  const value = dict.lookup(PDFName.of(key));
  if (!(value instanceof PDFArray)) return [];
  const out: number[] = [];
  for (let i = 0; i < value.size(); i++) {
    const item = value.lookup(i);
    if (item instanceof PDFNumber) out.push(item.asNumber());
  }
  return out;
}

export function toWinAnsi(text: string, font: PDFFont): string {
  const supported = new Set(font.getCharacterSet());
  return Array.from(text.replace(/\r\n?/g, "\n").replace(/\t/g, "    "))
    .map((ch) => (ch === "\n" || supported.has(ch.codePointAt(0)!) ? ch : "?"))
    .join("");
}

export const FAMILY_NAMES = {
  courier: "Courier",
  times: "Times-Roman",
  helvetica: "Helvetica",
} as const;

export function familyOf(fontName: string): keyof typeof FAMILY_NAMES {
  const lower = fontName.toLowerCase();
  if (/cour/.test(lower)) return "courier";
  if (/times|tiro|roman/.test(lower)) return "times";
  return "helvetica";
}

export const rgbToHex = (rgb: [number, number, number]) =>
  `#${rgb
    .map((c) =>
      Math.round(c * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;

export function hexToRgb(hex: string): [number, number, number] {
  const value = parseInt(hex.slice(1), 16);
  return [(value >> 16) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
}

export interface PaintedText {
  ops: string[];
  fonts: Map<string, PDFFont>;
}

export function paintPlain(
  lines: string[],
  font: PDFFont,
  spec: FontSpec,
  da: DefaultAppearance,
  box: BoxMetrics,
): PaintedText {
  const { width, height, pad, align } = box;
  const ascent = font.heightAtSize(da.size, { descender: false });
  const ops: string[] = ["BT", `/${spec.key} ${n(da.size)} Tf`, `${da.rgb.map(n).join(" ")} rg`];
  lines.forEach((line, index) => {
    const lineWidth = font.widthOfTextAtSize(line, da.size);
    const x = align === 1 ? (width - lineWidth) / 2 : align === 2 ? width - pad - lineWidth : pad;
    const y = height - pad - ascent - index * da.size * LINE_HEIGHT;
    ops.push(`1 0 0 1 ${n(x)} ${n(y)} Tm ${font.encodeText(line).toString()} Tj`);
  });
  ops.push("ET");
  return { ops, fonts: new Map([[spec.key, font]]) };
}

export interface BoxMetrics {
  width: number;
  height: number;
  pad: number;
  align: number;
}

export function paintRich(lines: Line[], fonts: Map<string, PDFFont>, box: BoxMetrics): PaintedText {
  const { width, height, pad, align } = box;
  const ops: string[] = [];
  let top = height - pad;
  for (const line of lines) {
    const baseline = top - line.ascent;
    let x = align === 1 ? (width - line.width) / 2 : align === 2 ? width - pad - line.width : pad;
    for (const piece of line.pieces) {
      const font = fonts.get(piece.fontKey) as PDFFont;
      const colour = hexToRgb(piece.colour).map(n).join(" ");
      ops.push("BT", `/${piece.fontKey} ${n(piece.size)} Tf`, `${colour} rg`);
      ops.push(`1 0 0 1 ${n(x)} ${n(baseline)} Tm ${font.encodeText(piece.text).toString()} Tj`, "ET");
      const stroke = Math.max(0.5, piece.size * 0.06);
      if (piece.underline)
        ops.push(`${colour} rg ${n(x)} ${n(baseline - piece.size * 0.15)} ${n(piece.width)} ${n(stroke)} re f`);
      if (piece.strike)
        ops.push(`${colour} rg ${n(x)} ${n(baseline + piece.size * 0.28)} ${n(piece.width)} ${n(stroke)} re f`);
      x += piece.width;
    }
    top -= line.height;
  }
  return { ops, fonts };
}

/** A PDF literal string; `text` must be ASCII, which `richToXhtml` guarantees by writing other characters as entities. */
export const asciiLiteral = (text: string) => PDFString.of(text.replace(/[\\()]/g, "\\$&"));

export async function embedCached(doc: PDFDocument, spec: FontSpec, cache: Map<string, PDFFont>): Promise<PDFFont> {
  let font = cache.get(spec.key);
  if (!font) {
    font = await doc.embedFont(spec.font);
    cache.set(spec.key, font);
  }
  return font;
}

/** The four weight and slant variants of the box's font family, embedded, keyed by their resource names. */
export async function embedVariants(doc: PDFDocument, fontName: string, cache: Map<string, PDFFont>) {
  const family = familyOf(fontName);
  const variants = new Map<string, { key: string; font: PDFFont }>();
  for (const bold of [false, true]) {
    for (const italic of [false, true]) {
      const spec = standardFontFor(`${family} ${bold ? "bold" : ""} ${italic ? "italic" : ""}`);
      variants.set(`${bold}${italic}`, {
        key: spec.key,
        font: await embedCached(doc, spec, cache),
      });
    }
  }
  return variants;
}
