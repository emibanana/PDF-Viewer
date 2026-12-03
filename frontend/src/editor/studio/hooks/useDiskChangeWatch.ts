import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { alert } from "@editor/components/toast";
import { useAllFiles, useFileActions } from "@editor/contexts/FileContext";
import { useViewer } from "@editor/contexts/ViewerContext";
import { discardEditsAt } from "@editor/contexts/file/storedFileReconciler";
import { askDiskChange } from "@editor/services/diskChangePrompt";
import { checkDiskFile } from "@editor/services/diskWatch";
import { isTauriRuntime } from "@editor/services/tauriFiles";
import { hasUnsavedWork } from "@editor/services/unsavedWork";

const POLL_MS = 2000;

/**
 * Keeps open files that came from disk in step with it. A file another program rewrote is
 * re-read and swapped in place, with a toast; one with unsaved edits asks first (keep mine, or
 * reload from disk). Polls while the window is visible and at once when it regains focus, which
 * is when a file edited elsewhere is usually looked at again.
 */
export function useDiskChangeWatch(): void {
  const { t } = useTranslation();
  const { fileStubs } = useAllFiles();
  const { actions } = useFileActions();
  const { activeFileId } = useViewer();
  const latest = useRef({ fileStubs, actions, activeFileId, t });
  latest.current = { fileStubs, actions, activeFileId, t };

  useEffect(() => {
    if (!isTauriRuntime()) return undefined;
    let running = false;
    let stopped = false;

    const handle = async (path: string) => {
      const { fileStubs: stubs, actions: fileActions, activeFileId: active, t: translate } = latest.current;
      const owners = stubs.filter((stub) => stub.localFilePath?.toLowerCase() === path.toLowerCase());
      if (owners.length === 0) return;
      const unsaved = owners.some((stub) => stub.isDirty || (stub.id === active && hasUnsavedWork()));
      if (unsaved && (await askDiskChange(owners[0].name)) === "keep") return;
      if (unsaved) discardEditsAt([path]);
      await fileActions.reconcileOpenFiles([path]);
      alert({
        alertType: "neutral",
        title: translate("diskChange.reloaded", "Reloaded {{name}} from disk", { name: owners[0].name }),
        expandable: false,
      });
    };

    const poll = async () => {
      if (running || stopped || document.visibilityState === "hidden") return;
      running = true;
      try {
        const paths = new Set<string>();
        for (const stub of latest.current.fileStubs) if (stub.localFilePath) paths.add(stub.localFilePath);
        for (const path of paths) {
          if ((await checkDiskFile(path)) === "changed") await handle(path);
        }
      } finally {
        running = false;
      }
    };

    const timer = setInterval(() => void poll(), POLL_MS);
    const onFocus = () => void poll();
    window.addEventListener("focus", onFocus);
    return () => {
      stopped = true;
      clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, []);
}
