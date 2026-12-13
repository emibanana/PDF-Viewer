import type { RichParagraph } from "@editor/services/markups/richText";
import type { VectorText } from "@editor/services/pdfEdit/appearanceVectors";

export interface TextBoxExtras {
  /** How far the file turns the text inside the box (`/Rotate`), degrees counterclockwise. */
  turn: number;
  /** Space between the border and the text, points. */
  margin: number;
  /** Line pitch as a multiple of the font size. */
  lineHeight: number;
  /** Styled runs from `/RC`, or null when the box has one style. They apply while the text equals `plain`. */
  runs: RichParagraph[] | null;
  /** The box's size and text colour as read; a run's own are dropped once the box's are changed. */
  base: { size: number; colour: string };
  /** `/Contents` with `\n` line breaks, as read. */
  plain: string;
}

export interface CaptionExtras {
  /** The value's text runs as the file draws them, in points from the left and top of `/Rect`, y down. */
  runs: VectorText[];
  /** The measured points relative to `/Rect` at load; a caption is only placed while they are unchanged. */
  geometry: string;
}

/** What the annotation engine does not read from a markup but its drawing depends on. */
export interface FileMarkupExtras {
  text?: TextBoxExtras;
  /** Bluebeam's `/FillOpacity`: the fill's alpha, apart from the outline's `/CA`. */
  fillOpacity?: number;
  caption?: CaptionExtras;
}

const byName = new Map<string, FileMarkupExtras>();

/** Extras of the documents opened, keyed by `/NM`. */
export function rememberMarkupExtras(entries: Iterable<[string, FileMarkupExtras]>): void {
  for (const [name, extras] of entries) byName.set(name, extras);
}

export function markupExtrasFor(name: string): FileMarkupExtras | undefined {
  return byName.get(name);
}

export function resetMarkupExtrasForTests(): void {
  byName.clear();
}
