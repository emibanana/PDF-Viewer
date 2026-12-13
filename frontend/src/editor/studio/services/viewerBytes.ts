import { ensureUniqueAnnotationNames } from "@editor/services/pdfEdit/annotationNames";
import { rememberDimensionExtras } from "@editor/services/markups/dimensionExtras";
import { rememberMarkupExtras } from "@editor/services/markups/fileMarkupExtras";
import { rememberPageTurns } from "@editor/services/markups/pageTurns";

/**
 * Repairs files the viewer would draw wrongly (see `ensureUniqueAnnotationNames`) and notes what
 * the annotation plugin does not expose: how the dimensions in it are laid out, what other
 * programs' markups need to be drawn as they are there, and how each page is turned.
 */
export async function prepareViewerBytes(buffer: ArrayBuffer): Promise<ArrayBuffer> {
  return ensureUniqueAnnotationNames(buffer, ({ dimensions, markups, rotations }) => {
    rememberDimensionExtras(dimensions);
    rememberMarkupExtras(markups);
    rememberPageTurns(rotations);
  });
}
