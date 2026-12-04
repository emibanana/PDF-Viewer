import i18n from "i18next";
import { alert } from "@editor/components/toast";

/** What a failed save was doing, so the report can offer to try it again or save elsewhere. */
export interface SaveFailureContext {
  /** The file's name in the workspace, shown when the error carries no path. */
  fileName: string;
  /** Runs the same save again. */
  retry?: () => void;
  /** Saves a copy somewhere else, through the Save as dialog. */
  saveCopy?: () => void;
}

/**
 * Seam for what the user sees around a save. Core only reports a failure as a toast; the studio
 * build shadows this file with a progress toast while saving and a dialog naming the cause on
 * failure.
 *
 * Runs `work`, showing that a save is in progress while it does. Saves started inside it (one per
 * file) share the one indicator.
 */
export function trackSave<T>(
  _fileName: string,
  work: () => Promise<T>,
): Promise<T> {
  return work();
}

/** The save in progress failed: the indicator ends without claiming success. */
export function markSaveFailed(): void {}

/** The save in progress was cancelled by the user (a closed Save as dialog). */
export function noteSaveCancelled(): void {}

/** Tells the user a save failed, and why. */
export function reportSaveFailure(
  error: unknown,
  _context: SaveFailureContext,
): void {
  alert({
    alertType: "error",
    title: i18n.t("fileEditor.saveFailed", "Save failed"),
    body: error instanceof Error ? error.message : String(error),
    privateBody: true,
    expandable: false,
  });
}
