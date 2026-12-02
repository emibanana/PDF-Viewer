import { useMemo } from "react";
import { useAllFiles } from "@editor/contexts/FileContext";
import { useViewer } from "@editor/contexts/ViewerContext";
import { isPdfFile } from "@editor/utils/fileUtils";
import { useSplitView } from "@editor/services/splitView/splitViewStore";

export interface SplitChoice {
  id: string;
  name: string;
  file: File;
}

/** The open PDFs the second pane can show. */
export function useSplitChoices(): SplitChoice[] {
  const { files, fileStubs } = useAllFiles();
  return useMemo(
    () =>
      files.flatMap((file, index) => {
        const stub = fileStubs[index];
        return stub && isPdfFile(file) ? [{ id: stub.id, name: stub.name, file }] : [];
      }),
    [files, fileStubs],
  );
}

/**
 * The second pane's document: the one chosen, else the first open PDF that is not the viewer's.
 * `viewerFileId` is the viewer's own, which the pane never offers.
 */
export function useSplitDocument(): { choices: SplitChoice[]; viewerFileId: string | null; shown: SplitChoice | null } {
  const split = useSplitView();
  const choices = useSplitChoices();
  const { activeFileId } = useViewer();
  const viewerFileId = activeFileId ?? choices[0]?.id ?? null;
  const shown =
    choices.find((choice) => choice.id === split.fileId) ?? choices.find((choice) => choice.id !== viewerFileId) ?? null;
  return { choices, viewerFileId, shown };
}
