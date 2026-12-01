import { extractPageMeasureScales } from "@editor/utils/pdfMeasurementExtraction";
import { getActiveFileKey, restoreFileScales } from "@editor/services/markups/pageScaleStore";

/**
 * A scale edit is not in the document history, so undoing the discarded edits leaves the new
 * scale in the store while the markups go back to the old one, and Comments and list values
 * disagree. The scales are read back from the saved file.
 */
export async function afterViewerDiscard(savedFile: Blob | null): Promise<void> {
  const fileKey = getActiveFileKey();
  if (!fileKey || !savedFile) return;
  restoreFileScales(fileKey, await extractPageMeasureScales(savedFile));
}
