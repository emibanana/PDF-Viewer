import { useCallback, useRef } from "react";
import { useAllFiles, useFileActions } from "@editor/contexts/FileContext";
import { useViewer } from "@editor/contexts/ViewerContext";
import { isStirlingFile } from "@editor/types/fileContext";
import { hasUnsavedWork } from "@editor/services/unsavedWork";
import { confirmLeaveUnsaved } from "@editor/services/unsavedPrompt";

/**
 * Closes the document the viewer shows. A document with unsaved changes asks first (save,
 * discard or keep working). The next file is picked before the close, so the viewer and sidebar
 * never point at one that is gone, and closing the last returns to the file list.
 */
export function useCloseViewerDocument(): () => Promise<void> {
  const { files, fileStubs } = useAllFiles();
  const { actions: fileActions } = useFileActions();
  const { activeFileId, setActiveFileId } = useViewer();

  const latest = useRef({ fileStubs });
  latest.current = { fileStubs };

  return useCallback(async () => {
    const file = (activeFileId ? files.find((f) => isStirlingFile(f) && f.fileId === activeFileId) : null) ?? files[0];
    const countBeforeRemove = files.length;
    if (file && isStirlingFile(file)) {
      const fileId = file.fileId;
      const unsaved = () => hasUnsavedWork() || latest.current.fileStubs.some((stub) => stub.id === fileId && stub.isDirty);
      if (unsaved() && !(await confirmLeaveUnsaved(unsaved))) return;
      const nextFile = files.find((f) => isStirlingFile(f) && f.fileId !== fileId) ?? null;
      await fileActions.removeFiles([fileId], false);
      if (countBeforeRemove > 1 && nextFile && isStirlingFile(nextFile)) {
        setActiveFileId(nextFile.fileId);
      }
    }
  }, [files, activeFileId, setActiveFileId, fileActions]);
}
