/**
 * Seam for the dialog that explains a failed save. Core reports failures as toasts, so it has
 * nothing to mount; the studio build shadows this file with the dialog.
 */
export function SaveErrorDialogHost() {
  return null;
}
