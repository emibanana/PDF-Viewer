import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { alert } from "@editor/components/toast";
import { useAllFiles, useFileActions } from "@editor/contexts/FileContext";
import { discardEditsAt, takeReloadedNames } from "@editor/contexts/file/storedFileReconciler";
import { askDiskChange } from "@editor/services/diskChangePrompt";
import { checkDiskFile, pruneDiskWatch } from "@editor/services/diskWatch";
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
  const latest = useRef({ fileStubs, actions, t });
  latest.current = { fileStubs, actions, t };

  useEffect(() => {
    if (!isTauriRuntime()) return undefined;
    let running = false;
    let stopped = false;

    const handle = async (path: string) => {
      const { fileStubs: stubs, actions: fileActions, t: translate } = latest.current;
      const owners = stubs.filter((stub) => stub.localFilePath?.toLowerCase() === path.toLowerCase());
      if (owners.length === 0) return;
      // This hook mounts above the viewer, so it cannot tell which file the viewer's unsaved edits
      // belong to: any unsaved edit makes a changed file ask first.
      const unsaved = owners.some((stub) => stub.isDirty) || hasUnsavedWork();
      if (unsaved && (await askDiskChange(owners[0].name)) === "keep") return;
      if (unsaved) discardEditsAt([path]);
      takeReloadedNames();
      await fileActions.reconcileOpenFiles([path]);
      const [name] = takeReloadedNames();
      if (name) {
        alert({
          alertType: "neutral",
          title: translate("diskChange.reloaded", "Reloaded {{name}} from disk", { name }),
          expandable: false,
        });
      }
    };

    const poll = async () => {
      if (running || stopped || document.visibilityState === "hidden") return;
      running = true;
      try {
        const paths = new Set<string>();
        for (const stub of latest.current.fileStubs) if (stub.localFilePath) paths.add(stub.localFilePath);
        pruneDiskWatch(paths);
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
