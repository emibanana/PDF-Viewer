import { useMemo, useSyncExternalStore } from "react";
import { useAllFiles } from "@editor/contexts/FileContext";
import { useViewer } from "@editor/contexts/ViewerContext";
import { getMarkupSelection, subscribeMarkupAnnotations } from "@editor/services/markups/markupController";
import { runListCommand, type MarkupsListSource } from "@editor/services/markups/listSource";
import { useMarkupsUi } from "@editor/services/markups/markupsUiStore";
import { useMarkupRows } from "@editor/services/markups/useMarkupRows";

/** The Markups List's data from the document open in this window's viewer. */
export function useLocalListSource(): MarkupsListSource {
  const rows = useMarkupRows();
  const selection = useSyncExternalStore(subscribeMarkupAnnotations, getMarkupSelection);
  const focusedId = useMarkupsUi((state) => state.selectedAnnotationId);
  const { activeFileId } = useViewer();
  const { fileStubs } = useAllFiles();
  const fileName = fileStubs.find((stub) => stub.id === activeFileId)?.name ?? fileStubs[0]?.name ?? null;
  return useMemo(
    () => ({ snapshot: { rows, selection: [...selection], focusedId, fileName }, send: runListCommand }),
    [rows, selection, focusedId, fileName],
  );
}
