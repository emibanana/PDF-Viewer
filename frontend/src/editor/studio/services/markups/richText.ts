/**
 * Styled text of a text box. A run is a stretch of text with one style; a paragraph is the runs
 * between two line breaks. The same model reads the PDF's rich contents (`/RC`, the XHTML
 * subset Acrobat and Revu write) and the HTML of the Properties editor, and writes `/RC` back.
 * A style left undefined means "as the box's default", so a box with no styling stays plain.
 */
interface RichRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  /** Points. */
  size?: number;
  /** `#rrggbb`. */
  colour?: string;
}

export type RichParagraph = RichRun[];

/** What the box's default appearance (`/DA`) says; runs without a style of their own take these. */
export interface RichBase {
  size: number;
  colour: string;
  /** PDF base font family: Helvetica, Times-Roman or Courier. */
  family: string;
}

const KEY = "richText";
const MAX_PARAGRAPHS = 2000;
/** A longer `/RC` than any real text box is cut off before it is scanned. */
const MAX_HTML = 500_000;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const STYLE_KEYS = ["bold", "italic", "underline", "strike"] as const;

function sameStyle(a: RichRun, b: RichRun): boolean {
  return STYLE_KEYS.every((key) => !!a[key] === !!b[key]) && a.size === b.size && a.colour === b.colour;
}

/** Joins neighbouring runs with the same style and drops empty ones. */
function tidy(paragraph: RichParagraph): RichParagraph {
  const out: RichParagraph = [];
  for (const run of paragraph) {
    if (run.text === "") continue;
    const last = out[out.length - 1];
    if (last && sameStyle(last, run)) last.text += run.text;
    else out.push({ ...run });
  }
  return out;
}

export function plainOf(paragraphs: readonly RichParagraph[]): string {
  return paragraphs.map((paragraph) => paragraph.map((run) => run.text).join("")).join("\n");
}

/** Whether any run carries a style, so the box needs more than its default appearance. */
export function isStyled(paragraphs: readonly RichParagraph[]): boolean {
  return paragraphs.some((paragraph) =>
    paragraph.some((run) => STYLE_KEYS.some((key) => run[key]) || run.size !== undefined || run.colour !== undefined),
  );
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name[0] === "#") {
      const code = name[1].toLowerCase() === "x" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return ENTITIES[name.toLowerCase()] ?? whole;
  });
}

/**
 * Escapes text for XML and HTML. Everything outside printable ASCII becomes a numeric entity, so a
 * PDF literal string can hold the result (`/RC` as hex UTF-16 is not readable by pdf.js).
 */
export const escapeXml = (text: string) =>
  Array.from(text, (ch) => {
    const code = ch.codePointAt(0) as number;
    if (ch === "&") return "&amp;";
    if (ch === "<") return "&lt;";
    if (ch === ">") return "&gt;";
    return code < 32 || code > 126 ? `&#${code};` : ch;
  }).join("");

function toHex(channel: number): string {
  return Math.max(0, Math.min(255, Math.round(channel))).toString(16).padStart(2, "0");
}

/** `#rgb`, `#rrggbb` or `rgb(r, g, b)` as `#rrggbb`; undefined for anything else. */
export function normaliseColour(value: string): string | undefined {
  const text = value.trim().toLowerCase();
  const hex = text.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/);
  if (hex) {
    const digits = hex[1].length === 3 ? [...hex[1]].map((d) => d + d).join("") : hex[1];
    return `#${digits}`;
  }
  const rgb = text.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/);
  return rgb ? `#${toHex(+rgb[1])}${toHex(+rgb[2])}${toHex(+rgb[3])}` : undefined;
}

function sizeInPoints(value: string): number | undefined {
  const match = value.trim().match(/^([\d.]+)\s*(pt|px)?$/i);
  if (!match) return undefined;
  const size = match[2]?.toLowerCase() === "px" ? parseFloat(match[1]) * 0.75 : parseFloat(match[1]);
  return size > 0 && size <= 400 ? Math.round(size * 10) / 10 : undefined;
}

type Style = Omit<RichRun, "text">;

/** Reads the declarations of a `style="..."` attribute that change a run. */
function applyDeclarations(style: Style, css: string, base: RichBase | undefined): Style {
  const next = { ...style };
  for (const declaration of css.split(";")) {
    const colon = declaration.indexOf(":");
    if (colon < 0) continue;
    const property = declaration.slice(0, colon).trim().toLowerCase();
    const value = declaration.slice(colon + 1).trim().toLowerCase();
    if (property === "font-weight") next.bold = value === "bold" || value === "bolder" || (parseInt(value, 10) || 0) >= 600;
    else if (property === "font-style") next.italic = value === "italic" || value === "oblique";
    else if (property === "text-decoration" || property === "text-decoration-line") {
      next.underline = value.includes("underline");
      next.strike = value.includes("line-through");
    } else if (property === "color") next.colour = normaliseColour(value);
    else if (property === "font-size") next.size = sizeInPoints(value);
  }
  // A value equal to the box's own default is no style at all.
  if (base && next.size === base.size) delete next.size;
  if (base && next.colour === base.colour) delete next.colour;
  for (const key of STYLE_KEYS) if (!next[key]) delete next[key];
  return next;
}

const BLOCK_TAGS = new Set(["p", "div", "li", "h1", "h2", "h3", "h4", "h5", "h6"]);
// No whitespace group after the attributes: `<a` followed by many spaces and no `>` would
// otherwise backtrack cubically.
const TAG = /<(\/?)([a-z][a-z0-9:]*)(\s[^<>]*?)?(\/?)>/gi;
const SKIPPED_OPEN = /<(?:\?|script\b|style\b|head\b)/gi;

/**
 * Removes processing instructions and `script`, `style` and `head` blocks. An unterminated one
 * drops the rest of the input; each search moves forward only, so hostile input stays linear.
 */
function stripSkippedBlocks(source: string): string {
  const lower = source.toLowerCase();
  let out = "";
  let cursor = 0;
  SKIPPED_OPEN.lastIndex = 0;
  for (let open = SKIPPED_OPEN.exec(source); open !== null; open = SKIPPED_OPEN.exec(source)) {
    out += source.slice(cursor, open.index);
    const name = open[0].slice(1);
    const closing = name === "?" ? "?>" : `</${name.toLowerCase()}`;
    const closeAt = lower.indexOf(closing, open.index + open[0].length);
    if (closeAt < 0) return out;
    const end = name === "?" ? closeAt + 2 : lower.indexOf(">", closeAt) + 1;
    if (end === 0) return out;
    cursor = end;
    SKIPPED_OPEN.lastIndex = cursor;
  }
  return out + source.slice(cursor);
}

/**
 * Reads the XHTML/HTML subset of rich contents: paragraphs (`p`, `div`, `br`) and the styles
 * `b`, `strong`, `i`, `em`, `u`, `s`, `strike`, `font color` and `span style` carry. Anything
 * else is skipped but its text is kept. `base` is the box's default, so a style that only
 * repeats it is not recorded. Never throws.
 */
export function parseRichHtml(html: string, base?: RichBase): RichParagraph[] {
  const source = stripSkippedBlocks(html.length > MAX_HTML ? html.slice(0, MAX_HTML) : html);
  const paragraphs: RichParagraph[] = [[]];
  const stack: { tag: string; style: Style }[] = [{ tag: "", style: {} }];
  const current = () => stack[stack.length - 1].style;
  const newParagraph = () => {
    if (paragraphs.length < MAX_PARAGRAPHS) paragraphs.push([]);
  };
  const lastIsEmpty = () => paragraphs[paragraphs.length - 1].length === 0;
  const addText = (raw: string) => {
    // A line break inside the markup is a space; the whitespace around it goes. Trimmed per line
    // rather than with `\s*\n\s*`, which backtracks quadratically on a long run of spaces.
    const lines = raw.replace(/\r\n?/g, "\n").split("\n");
    const text = decodeEntities(
      lines.map((line, index) => (index > 0 ? line.trimStart() : line)).map((line, index) => (index < lines.length - 1 ? line.trimEnd() : line)).join(" "),
    );
    if (text !== "") paragraphs[paragraphs.length - 1].push({ text, ...current() });
  };

  let cursor = 0;
  TAG.lastIndex = 0;
  for (let match = TAG.exec(source); match !== null; match = TAG.exec(source)) {
    addText(source.slice(cursor, match.index));
    cursor = match.index + match[0].length;
    const closing = match[1] === "/";
    const tag = match[2].toLowerCase().replace(/^.*:/, "");
    const attributes = match[3] ?? "";
    const selfClosing = match[4] === "/";
    if (tag === "br") {
      newParagraph();
      continue;
    }
    if (closing) {
      for (let depth = stack.length - 1; depth > 0; depth--) {
        if (stack[depth].tag === tag) {
          stack.length = depth;
          break;
        }
      }
      if (BLOCK_TAGS.has(tag) && !lastIsEmpty()) newParagraph();
      continue;
    }
    if (BLOCK_TAGS.has(tag) && !lastIsEmpty()) newParagraph();
    if (selfClosing) continue;
    let style = { ...current() };
    if (tag === "b" || tag === "strong") style.bold = true;
    else if (tag === "i" || tag === "em") style.italic = true;
    else if (tag === "u") style.underline = true;
    else if (tag === "s" || tag === "strike" || tag === "del") style.strike = true;
    const css = attributes.match(/\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    // The body's own style is the box's default, not a run style.
    if (css && tag !== "body") style = applyDeclarations(style, css[1] ?? css[2] ?? "", base);
    const colour = tag === "font" ? attributes.match(/\bcolor\s*=\s*(?:"([^"]*)"|'([^']*)')/i) : null;
    if (colour) style.colour = normaliseColour(colour[1] ?? colour[2] ?? "");
    stack.push({ tag, style });
  }
  addText(source.slice(cursor));
  while (paragraphs.length > 1 && lastIsEmpty()) paragraphs.pop();
  return paragraphs.map(tidy);
}

/** The CSS declarations that make `run` differ from the box default `base`, in a fixed order. */
export const richRunStyle = (run: RichRun, base: RichBase): string => {
  const parts: string[] = [];
  if (run.bold) parts.push("font-weight:bold");
  if (run.italic) parts.push("font-style:italic");
  const lines = [run.underline && "underline", run.strike && "line-through"].filter(Boolean);
  if (lines.length > 0) parts.push(`text-decoration:${lines.join(" ")}`);
  if (run.size !== undefined && run.size !== base.size) parts.push(`font-size:${run.size}pt`);
  if (run.colour !== undefined && run.colour !== base.colour) parts.push(`color:${run.colour}`);
  return parts.join(";");
};

/**
 * The paragraphs as the XHTML a PDF stores in `/RC`, in the form Acrobat writes it, so other
 * programs read the same styling the appearance shows.
 */
export function richToXhtml(paragraphs: readonly RichParagraph[], base: RichBase): string {
  const body = paragraphs
    .map((paragraph) => {
      const spans = paragraph
        .map((run) => {
          const style = richRunStyle(run, base);
          const text = escapeXml(run.text);
          return style ? `<span style="${style}">${text}</span>` : `<span>${text}</span>`;
        })
        .join("");
      return `<p dir="ltr">${spans}</p>`;
    })
    .join("");
  const bodyStyle = `font-size:${base.size}pt;font-family:${base.family};color:${base.colour}`;
  return (
    `<?xml version="1.0"?><body xmlns="http://www.w3.org/1999/xhtml" xmlns:xfa="http://www.xfa.org/schema/xfa-data/1.0/"` +
    ` xfa:APIVersion="Acrobat:11.0.0" xfa:spec="2.0.2" style="${bodyStyle}">${body}</body>`
  );
}

function readRun(value: unknown): RichRun | null {
  if (!isRecord(value) || typeof value.text !== "string") return null;
  const run: RichRun = { text: value.text };
  for (const key of STYLE_KEYS) if (value[key] === true) run[key] = true;
  if (typeof value.size === "number" && value.size > 0 && value.size <= 400) run.size = value.size;
  if (typeof value.colour === "string") run.colour = normaliseColour(value.colour);
  if (run.colour === undefined) delete run.colour;
  return run;
}

/** Reads `custom.richText` defensively: the JSON comes from a file and may be anything. */
export function readRichText(custom: unknown): RichParagraph[] | null {
  if (!isRecord(custom) || !isRecord(custom[KEY]) || !Array.isArray(custom[KEY].paragraphs)) return null;
  const paragraphs = custom[KEY].paragraphs
    .slice(0, MAX_PARAGRAPHS)
    .map((paragraph: unknown) => (Array.isArray(paragraph) ? paragraph.map(readRun).filter((run): run is RichRun => run !== null) : []));
  return paragraphs.length > 0 ? paragraphs : null;
}

/** A new `custom` with the rich text set, or removed for null; other keys are kept. */
export function mergeRichText(custom: unknown, paragraphs: readonly RichParagraph[] | null): Record<string, unknown> {
  const next = isRecord(custom) ? { ...custom } : {};
  if (paragraphs && isStyled(paragraphs)) next[KEY] = { v: 1, paragraphs };
  // The engine ignores an empty `custom`, so a removed styling is overwritten with an empty one.
  else if (KEY in next) next[KEY] = { v: 1, paragraphs: [] };
  return next;
}

/** The styled runs of a box, or null when its plain `contents` no longer match them (edited since, here or elsewhere). */
export function currentRichText(custom: unknown, contents: string | undefined): RichParagraph[] | null {
  const rich = readRichText(custom);
  return rich && isStyled(rich) && plainOf(rich) === (contents ?? "").replace(/\r\n?/g, "\n") ? rich : null;
}

/** Whether two sets of paragraphs would be stored as the same text, whatever order their styles were written in. */
export function sameRichText(a: readonly RichParagraph[], b: readonly RichParagraph[]): boolean {
  const base: RichBase = { size: 0, colour: "#000000", family: "Helvetica" };
  return richToXhtml(a, base) === richToXhtml(b, base);
}
