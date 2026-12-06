import { ensureUniqueAnnotationNames } from "@editor/services/pdfEdit/annotationNames";
import { rememberCalloutShapes } from "@editor/services/markups/calloutShapes";
import { rememberDimensionExtras } from "@editor/services/markups/dimensionExtras";
import { rememberUnfilledTextBoxes } from "@editor/services/markups/unfilledTextBoxes";
import { rememberPageTurns } from "@editor/services/markups/pageTurns";

/**
 * Repairs files the viewer would draw wrongly (see `ensureUniqueAnnotationNames`) and notes what
 * the annotation plugin does not expose: how the dimensions in it are laid out, the vectors of the
 * callouts it cannot lay out itself, the text boxes it would wrongly fill, and how each page is turned.
 */
export async function prepareViewerBytes(buffer: ArrayBuffer): Promise<ArrayBuffer> {
  return ensureUniqueAnnotationNames(buffer, ({ dimensions, callouts, unfilledTextBoxes, rotations }) => {
    rememberDimensionExtras(dimensions);
    rememberCalloutShapes(callouts);
    rememberUnfilledTextBoxes(unfilledTextBoxes);
    rememberPageTurns(rotations);
  });
}
