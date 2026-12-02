import { ensureUniqueAnnotationNames } from "@editor/services/pdfEdit/annotationNames";
import { rememberCalloutShapes } from "@editor/services/markups/calloutShapes";
import { rememberDimensionExtras } from "@editor/services/markups/dimensionExtras";
import { rememberPageTurns } from "@editor/services/markups/pageTurns";

/**
 * Repairs files the viewer would draw wrongly (see `ensureUniqueAnnotationNames`) and notes what
 * the annotation plugin does not expose: how the dimensions in it are laid out, the vectors of the
 * callouts it cannot lay out itself, and how each page is turned.
 */
export async function prepareViewerBytes(buffer: ArrayBuffer): Promise<ArrayBuffer> {
  return ensureUniqueAnnotationNames(buffer, ({ dimensions, callouts, rotations }) => {
    rememberDimensionExtras(dimensions);
    rememberCalloutShapes(callouts);
    rememberPageTurns(rotations);
  });
}
