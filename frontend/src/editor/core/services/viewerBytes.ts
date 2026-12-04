/**
 * Last step before a PDF's bytes are handed to the viewer's engine: bytes in, bytes out. Core returns
 * them untouched; the studio build shadows this file to repair what the viewer cannot display
 * correctly as written (see `studio/services/viewerBytes.ts`).
 */
export async function prepareViewerBytes(
  buffer: ArrayBuffer,
): Promise<ArrayBuffer> {
  return buffer;
}
