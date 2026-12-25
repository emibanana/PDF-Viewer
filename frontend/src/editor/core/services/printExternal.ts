/**
 * Seam for printing through another app where the webview cannot print the PDF engine's frame.
 * The core build prints in the webview; the studio build shadows this on macOS and Linux.
 */
export const printsExternally = (): boolean => false;

export async function printPdfExternally(_bytes: ArrayBuffer): Promise<void> {
  throw new Error("External printing is not available");
}
