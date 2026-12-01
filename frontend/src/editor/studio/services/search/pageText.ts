import type { TextRange } from "@editor/services/search/searchQuery";

/** One run of text as pdf.js reports it; the fields of its `TextItem` that the index uses. */
export interface PdfTextItem {
  str: string;
  /** [a, b, c, d, e, f]: baseline origin in e, f, writing direction in a, b. */
  transform: number[];
  width: number;
  height: number;
  hasEOL?: boolean;
  /** Key into the page's font styles, so a measurer can pick the font. */
  fontName?: string;
}

/** A rectangle in page points, origin top-left, y down: the space the annotation plugin uses. */
export interface PageRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface TextSegment {
  start: number;
  end: number;
  item: PdfTextItem;
}

/** A page's text plus where each character sits, enough to turn a match into rectangles. */
export interface PageText {
  text: string;
  segments: TextSegment[];
  project: (x: number, y: number) => [number, number];
  /** Width of `text` in the item's font, in any unit; only ratios are used. Absent means even spacing. */
  measure?: (item: PdfTextItem, text: string) => number;
}

const DESCENT = 0.2;
const ASCENT = 0.85;

/**
 * Joins a page's text items into one string. `project` maps pdf.js user space to page points
 * (y down), so rotated pages and crop boxes are the caller's concern, not the index's.
 */
export function buildPageText(items: PdfTextItem[], project: PageText["project"], measure?: PageText["measure"]): PageText {
  let text = "";
  const segments: TextSegment[] = [];
  for (const item of items) {
    if (typeof item.str !== "string" || item.str.length === 0) {
      if (item.hasEOL) text += "\n";
      continue;
    }
    segments.push({ start: text.length, end: text.length + item.str.length, item });
    text += item.str;
    if (item.hasEOL) text += "\n";
  }
  return { text, segments, project, measure };
}

/** How far along the item's width character `index` starts, 0 to 1. */
function fractionAt(item: PdfTextItem, index: number, measure: PageText["measure"]): number {
  if (index <= 0) return 0;
  if (index >= item.str.length) return 1;
  if (measure) {
    const whole = measure(item, item.str);
    if (whole > 0) return measure(item, item.str.slice(0, index)) / whole;
  }
  return index / item.str.length;
}

function rectOfSpan(item: PdfTextItem, from: number, to: number, page: PageText): PageRect | null {
  const { project, measure } = page;
  const [a, b, , , e, f] = item.transform;
  const norm = Math.hypot(a, b) || 1;
  const ux = a / norm;
  const uy = b / norm;
  const height = item.height || norm;
  const along0 = fractionAt(item, from, measure) * item.width;
  const along1 = fractionAt(item, to, measure) * item.width;
  const corners = [
    [along0, -DESCENT * height],
    [along1, -DESCENT * height],
    [along1, ASCENT * height],
    [along0, ASCENT * height],
  ].map(([along, up]) => project(e + ux * along - uy * up, f + uy * along + ux * up));
  const xs = corners.map((corner) => corner[0]);
  const ys = corners.map((corner) => corner[1]);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  const width = Math.max(...xs) - x;
  const rectHeight = Math.max(...ys) - y;
  if (!Number.isFinite(x + y + width + rectHeight) || width <= 0 || rectHeight <= 0) return null;
  return { x, y, width, height: rectHeight };
}

/**
 * The rectangles covering `range`, one per text item it touches. Characters are placed by
 * proportion of the item's width, so a proportional font can be off by a fraction of a
 * character; callers that must cover text (redaction) should pad.
 */
export function rectsForRange(page: PageText, range: TextRange): PageRect[] {
  const rects: PageRect[] = [];
  for (const segment of page.segments) {
    if (segment.end <= range.start) continue;
    if (segment.start >= range.end) break;
    const from = Math.max(range.start, segment.start) - segment.start;
    const to = Math.min(range.end, segment.end) - segment.start;
    const rect = rectOfSpan(segment.item, from, to, page);
    if (rect) rects.push(rect);
  }
  return rects;
}

const SNIPPET_CONTEXT = 32;

/** The matched text with some surrounding words, on one line, split so the match can be bolded. */
export function snippetFor(text: string, range: TextRange): { before: string; match: string; after: string } {
  const flat = (value: string) => value.replace(/\s+/g, " ");
  const from = Math.max(0, range.start - SNIPPET_CONTEXT);
  const to = Math.min(text.length, range.end + SNIPPET_CONTEXT);
  return {
    before: (from > 0 ? "…" : "") + flat(text.slice(from, range.start)).trimStart(),
    match: flat(text.slice(range.start, range.end)),
    after: flat(text.slice(range.end, to)).trimEnd() + (to < text.length ? "…" : ""),
  };
}
