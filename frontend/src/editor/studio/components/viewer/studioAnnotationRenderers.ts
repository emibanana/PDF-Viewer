import type { BoxedAnnotationRenderer } from "@embedpdf/plugin-annotation/react";
import { DIMENSION_RENDERER } from "@editor/components/viewer/markups/DimensionAnnotation";
import { CALLOUT_RENDERER, TEXT_BOX_RENDERER } from "@editor/components/viewer/markups/TextBoxAnnotation";
import { TRANSLUCENT_SHAPE_RENDERERS } from "@editor/components/viewer/markups/TranslucentShape";

/** The studio's own renderers; see the core file of the same name. */
export const STUDIO_ANNOTATION_RENDERERS: BoxedAnnotationRenderer[] = [
  DIMENSION_RENDERER,
  CALLOUT_RENDERER,
  TEXT_BOX_RENDERER,
  ...TRANSLUCENT_SHAPE_RENDERERS,
];
