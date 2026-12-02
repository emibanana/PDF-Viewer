import { useOverlayOpen } from "@editor/services/overlay/overlayStore";
import { useSplitView } from "@editor/services/splitView/splitViewStore";

/** True while the split view or the overlay compare sits beside the viewer; both bring their own bar. */
export function useViewerSplitOpen(): boolean {
  const splitOpen = useSplitView().open;
  const overlayOpen = useOverlayOpen();
  return splitOpen || overlayOpen;
}
