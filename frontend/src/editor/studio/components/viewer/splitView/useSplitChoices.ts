import { useEffect, useMemo } from "react";
import { useAllFiles } from "@editor/contexts/FileContext";
import { useViewer } from "@editor/contexts/ViewerContext";
import { isPdfFile } from "@editor/utils/fileUtils";
import {
  followSplitFile,
  useSplitView,
} from "@editor/services/splitView/splitViewStore";

export interface SplitChoice {
  id: string;
  name: string;
  file: File;
  /** The version this one replaced. */
  parentId?: string;
}

/** The open PDFs the second pane can show. */
export function useSplitChoices(): SplitChoice[] {
  const { files, fileStubs } = useAllFiles();
  return useMemo(
    () =>
      files.flatMap((file, index) => {
        const stub = fileStubs[index];
        return stub && isPdfFile(file) ? [{ id: stub.id, name: stub.name, file, parentId: stub.parentFileId }] : [];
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
  // Saving replaces a file with a new version under a new id; the pane goes with it.
  const chosen =
    choices.find((choice) => choice.id === split.fileId) ??
    (split.fileId ? choices.find((choice) => choice.parentId === split.fileId) : undefined);
  const shown = chosen ?? choices.find((choice) => choice.id !== viewerFileId) ?? null;
  const replacedBy = chosen && chosen.id !== split.fileId ? chosen.id : null;
  useEffect(() => {
    if (replacedBy) followSplitFile(replacedBy);
  }, [replacedBy]);
  return { choices, viewerFileId, shown };
}
