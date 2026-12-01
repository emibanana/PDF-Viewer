/**
 * Whether a second document is open beside the viewer. Core never has one; the studio build
 * shadows this file (`studio/components/viewer/useViewerSplitOpen.ts`). While it is true the
 * viewer hands its floating bar and the workbench's whole-canvas drop overlay to the split view,
 * which draws one of each across both panes.
 */
export function useViewerSplitOpen(): boolean {
  return false;
}
