import { markupExtrasFor } from "@editor/services/markups/fileMarkupExtras";

/** The fill's own alpha: the one set here, else the file's `/FillOpacity`; null when the markup has one opacity. */
export function fillOpacityOf(annotation: { id: string; custom?: unknown }): number | null {
  const own = (annotation.custom as { fillOpacity?: unknown } | null | undefined)?.fillOpacity;
  if (typeof own === "number" && own >= 0 && own <= 1) return own;
  return markupExtrasFor(annotation.id)?.fillOpacity ?? null;
}
