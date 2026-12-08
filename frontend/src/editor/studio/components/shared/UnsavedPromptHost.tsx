import { useRef, useState } from "react";
import { useAllFiles, useFileSelectors } from "@editor/contexts/FileContext";
import { useWorkbenchSave } from "@editor/hooks/useWorkbenchSave";
import { UnsavedChangesDialog } from "@editor/components/shared/UnsavedChangesDialog";
import { DiskChangeDialog } from "@editor/components/shared/DiskChangeDialog";
import { AlreadyOpenDialog } from "@editor/components/shared/AlreadyOpenDialog";
import { answerUnsaved, useUnsavedPromptOpen } from "@editor/services/unsavedPrompt";

/**
 * The dialog behind {@link askUnsaved}: Save, Discard or Keep Working. Save is the toolbar's Save
 * (it commits the open editor's edits and saves the file the view shows), then every other open
 * file that still has unsaved changes is saved to where it came from.
 * Mounted inside the workbench providers because Save needs the viewer and the file state.
 * Also hosts the app's other mid-session questions: "file changed on disk" and "already open".
 */
export function UnsavedPromptHost() {
  const open = useUnsavedPromptOpen();
  const workbenchSave = useWorkbenchSave();
  const selectors = useFileSelectors();
  const { fileStubs } = useAllFiles();
  const [saving, setSaving] = useState(false);
  const latest = useRef({ fileStubs, workbenchSave, selectors });
  latest.current = { fileStubs, workbenchSave, selectors };

  const save = async () => {
    setSaving(true);
    try {
      await latest.current.workbenchSave.save();
      // Saving commits a version, which reaches the file state on the next render.
      await new Promise((resolve) => setTimeout(resolve, 100));
      const { fileStubs: stubs, workbenchSave: saver, selectors: files } = latest.current;
      for (const stub of stubs.filter((candidate) => candidate.isDirty && candidate.localFilePath)) {
        await saver.saver.saveStoredFile(stub, files.getFile(stub.id));
      }
    } finally {
      setSaving(false);
      answerUnsaved("save");
    }
  };

  return (
    <>
      <UnsavedChangesDialog
        opened={open}
        saving={saving}
        onSave={() => void save()}
        onDiscard={() => answerUnsaved("discard")}
        onKeepWorking={() => answerUnsaved("cancel")}
      />
      <DiskChangeDialog />
      <AlreadyOpenDialog />
    </>
  );
}
