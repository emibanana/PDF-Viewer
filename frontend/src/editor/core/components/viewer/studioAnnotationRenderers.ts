import type { BoxedAnnotationRenderer } from "@embedpdf/plugin-annotation/react";

/**
 * Renderers for annotations that need more than the plugin's built-ins draw, tried after the
 * viewer's own. Core has none; the studio build shadows this file with its dimension and callout
 * renderers.
 */
export const STUDIO_ANNOTATION_RENDERERS: BoxedAnnotationRenderer[] = [];
