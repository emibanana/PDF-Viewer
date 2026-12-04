/**
 * Runs after the viewer's unsaved edits were discarded, with the file as saved. Core has nothing to
 * undo; the studio build shadows this file to put the page scales back to the ones in the file
 * (see `studio/services/viewerDiscard.ts`).
 */
export async function afterViewerDiscard(
  _savedFile: Blob | null,
): Promise<void> {}
