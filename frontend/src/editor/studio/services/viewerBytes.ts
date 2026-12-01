import { ensureUniqueAnnotationNames } from "@editor/services/pdfEdit/annotationNames";

/** Repairs files the viewer would draw wrongly; see `ensureUniqueAnnotationNames`. */
export async function prepareViewerBytes(buffer: ArrayBuffer): Promise<ArrayBuffer> {
  return ensureUniqueAnnotationNames(buffer);
}
