import type { RichParagraph } from "@editor/services/markups/richText";

/** The metrics layout needs from a font; a pdf-lib `PDFFont` satisfies it. */
export interface MeasuringFont {
  widthOfTextAtSize(text: string, size: number): number;
  /** Ascender height with no descender, as pdf-lib's `heightAtSize(size, { descender: false })`. */
  ascentAtSize(size: number): number;
}

export interface LayoutDefaults {
  size: number;
  /** `#rrggbb`. */
  colour: string;
}

export interface Piece {
  text: string;
  /** Which of the font variants the caller resolved this piece to. */
  fontKey: string;
  size: number;
  colour: string;
  underline: boolean;
  strike: boolean;
  width: number;
}

export interface Line {
  pieces: Piece[];
  /** Trailing spaces are left out of the pieces and the width. */
  width: number;
  ascent: number;
  /** Distance down to the next line: the line's tallest text times {@link LINE_HEIGHT}. */
  height: number;
}

export const LINE_HEIGHT = 1.2;

/** `fontFor` maps a run's weight and slant to the font to measure and draw with. */
export type FontFor = (bold: boolean, italic: boolean) => { key: string; font: MeasuringFont };

interface Token {
  piece: Piece;
  ascent: number;
  space: boolean;
}

function tokenise(paragraph: RichParagraph, defaults: LayoutDefaults, fontFor: FontFor): Token[] {
  const tokens: Token[] = [];
  for (const run of paragraph) {
    const { key, font } = fontFor(!!run.bold, !!run.italic);
    const size = run.size ?? defaults.size;
    for (const text of run.text.split(/( +)/)) {
      if (text === "") continue;
      tokens.push({
        space: text[0] === " ",
        ascent: font.ascentAtSize(size),
        piece: {
          text,
          fontKey: key,
          size,
          colour: run.colour ?? defaults.colour,
          underline: !!run.underline,
          strike: !!run.strike,
          width: font.widthOfTextAtSize(text, size),
        },
      });
    }
  }
  return tokens;
}

function finish(tokens: Token[], fallbackSize: number, fallbackAscent: number): Line {
  const trimmed = [...tokens];
  while (trimmed.length > 0 && trimmed[trimmed.length - 1].space) trimmed.pop();
  const tallest = Math.max(fallbackSize, ...tokens.map((token) => token.piece.size));
  return {
    pieces: trimmed.map((token) => token.piece),
    width: trimmed.reduce((sum, token) => sum + token.piece.width, 0),
    ascent: Math.max(fallbackAscent, ...tokens.map((token) => token.ascent)),
    height: tallest * LINE_HEIGHT,
  };
}

/**
 * Breaks styled paragraphs into lines no wider than `maxWidth`, wrapping at spaces. A word wider
 * than the box takes a line of its own rather than being cut. An empty paragraph is a blank line
 * the height of the default text, so line breaks the user typed are kept.
 */
export function layoutRich(
  paragraphs: readonly RichParagraph[],
  defaults: LayoutDefaults,
  maxWidth: number,
  fontFor: FontFor,
): Line[] {
  const fallbackAscent = fontFor(false, false).font.ascentAtSize(defaults.size);
  const lines: Line[] = [];
  for (const paragraph of paragraphs) {
    const tokens = tokenise(paragraph, defaults, fontFor);
    let line: Token[] = [];
    let width = 0;
    let wrapped = false;
    for (const token of tokens) {
      if (!token.space && line.length > 0 && width + token.piece.width > maxWidth) {
        lines.push(finish(line, defaults.size, fallbackAscent));
        line = [];
        width = 0;
        wrapped = true;
      }
      // The spaces a wrap breaks at do not start the next line.
      if (token.space && wrapped && line.length === 0) continue;
      wrapped = false;
      line.push(token);
      width += token.piece.width;
    }
    lines.push(finish(line, defaults.size, fallbackAscent));
  }
  return lines;
}
