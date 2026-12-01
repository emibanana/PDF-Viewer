import { useSplitView } from "@editor/services/splitView/splitViewStore";

export function useViewerSplitOpen(): boolean {
  return useSplitView().open;
}
