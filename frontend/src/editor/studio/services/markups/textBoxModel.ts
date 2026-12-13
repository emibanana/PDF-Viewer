import { PdfAnnotationSubtype, type PdfAnnotationObject, type PdfFreeTextAnnoObject } from "@embedpdf/models";
import { markupExtrasFor } from "@editor/services/markups/fileMarkupExtras";
import { currentRichText, normaliseColour, type RichParagraph } from "@editor/services/markups/richText";

/** What `custom.textBox` records for the saved appearance of a text box edited here. */
export interface TextBoxCustom {
  /** How far the text is turned inside the box, degrees counterclockwise (`/Rotate`). */
  turn: number;
  /** Text colour, which `/DA` cannot hold apart from the border's. */
  colour: string;
  size: number;
  /** Space between the border and the text, points. */
  margin: number;
}

/** The margin of a text box made here. */
const NEW_BOX_MARGIN = 1;

export function isCallout(annotation: PdfAnnotationObject): annotation is PdfFreeTextAnnoObject {
  return (
    annotation.type === PdfAnnotationSubtype.FREETEXT &&
    annotation.intent === "FreeTextCallout" &&
    (annotation.calloutLine?.length ?? 0) >= 2
  );
}

export function textBoxCustomOf(custom: unknown): TextBoxCustom | null {
  const value = (custom as { textBox?: Partial<TextBoxCustom> } | null | undefined)?.textBox;
  return value && typeof value === "object"
    ? {
        turn: Number(value.turn) || 0,
        colour: String(value.colour ?? "#000000"),
        size: Number(value.size) || 12,
        margin: Number(value.margin ?? NEW_BOX_MARGIN) || 0,
      }
    : null;
}

export function textTurnOf(box: PdfFreeTextAnnoObject): number {
  return textBoxCustomOf(box.custom)?.turn ?? markupExtrasFor(box.id)?.text?.turn ?? 0;
}

export function textMarginOf(box: PdfFreeTextAnnoObject): number {
  return textBoxCustomOf(box.custom)?.margin ?? markupExtrasFor(box.id)?.text?.margin ?? NEW_BOX_MARGIN;
}

export const normaliseBreaks = (text: string) => text.replace(/\r\n?/g, "\n");

/**
 * The styled runs to draw, or null for plain text: the ones the user styled here, else the file's
 * `/RC` while the text is still what it was. A run keeps its own size and colour only while the
 * box's are the ones read with it, so restyling the whole box restyles every run.
 */
export function displayRuns(box: PdfFreeTextAnnoObject): RichParagraph[] | null {
  const own = currentRichText(box.custom, box.contents);
  if (own) return own;
  const extras = markupExtrasFor(box.id)?.text;
  if (!extras?.runs || normaliseBreaks(box.contents ?? "") !== extras.plain) return null;
  const sameSize = Math.abs((box.fontSize ?? 0) - extras.base.size) < 0.01;
  const sameColour = normaliseColour(box.fontColor ?? "") === extras.base.colour;
  return extras.runs.map((paragraph) =>
    paragraph.map(({ size, colour, ...run }) => ({
      ...run,
      ...(sameSize && { size }),
      ...(sameColour && { colour }),
    })),
  );
}
