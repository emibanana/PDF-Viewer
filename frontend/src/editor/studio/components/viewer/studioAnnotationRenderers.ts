import type { BoxedAnnotationRenderer } from "@embedpdf/plugin-annotation/react";
import { DIMENSION_RENDERER } from "@editor/components/viewer/markups/DimensionAnnotation";
import { UNFILLED_TEXT_RENDERER } from "@editor/components/viewer/markups/UnfilledTextAnnotation";
import { FLAT_CALLOUT_RENDERER } from "@editor/components/viewer/markups/FlatCalloutAnnotation";

/** The studio's own renderers; see the core file of the same name. */
export const STUDIO_ANNOTATION_RENDERERS: BoxedAnnotationRenderer[] = [DIMENSION_RENDERER, FLAT_CALLOUT_RENDERER, UNFILLED_TEXT_RENDERER];
