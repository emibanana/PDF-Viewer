import { useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useFileHandler } from "@editor/hooks/useFileHandler";
import { useAllFiles, useFileActions } from "@editor/contexts/FileContext";
import { useWindowTitle } from "@editor/hooks/useWindowTitle";
import { useUnsavedCloseGuard } from "@editor/hooks/useUnsavedCloseGuard";
import { useDiskChangeWatch } from "@editor/hooks/useDiskChangeWatch";
import { useOpenFileRegistry } from "@editor/hooks/useOpenFileRegistry";
import { pendingFilePathMappings } from "@editor/services/pendingFilePathMappings";
import { beginLaunchIngest } from "@editor/services/launchFiles";
import { isTauriRuntime, readPathAsFile } from "@editor/services/tauriFiles";
import { createQuickKey } from "@editor/types/fileContext";
import { preferencesService } from "@editor/services/preferencesService";

// The viewer opens in the reader; the editor is one switch away. Seeded at import,
// before the first render reads the startup view, and only if the user never chose.
if (!preferencesService.hasStoredPreference("defaultStartupView")) {
  preferencesService.setPreference("defaultStartupView", "read");
}

/**
 * Loads files the OS hands the app into the workspace: files passed on the
 * command line at launch, "open with" / double-click while the app is running,
 * and files dropped on the window. The Rust host queues their paths and emits
 * `files-changed`; each window pops the queue and opens what it finds.
 */
export function useAppInitialization(): void {
  const { addFiles } = useFileHandler();
  const { actions } = useFileActions();
  const { fileStubs } = useAllFiles();
  const draining = useRef(false);
  const latest = useRef({ addFiles, actions, fileStubs });
  latest.current = { addFiles, actions, fileStubs };
  useWindowTitle();
  useUnsavedCloseGuard();
  useDiskChangeWatch();
  useOpenFileRegistry(fileStubs);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    const drain = async () => {
      if (draining.current) return;
      draining.current = true;
      const endIngest = beginLaunchIngest();
      try {
        const paths = await invoke<string[]>("pop_opened_files");
        // Once popped the paths exist nowhere else, so load them even if this effect was
        // torn down meanwhile (React remounts effects in development).
        if (paths.length === 0) return;

        const loaded: { file: File; path: string }[] = [];
        for (const path of paths) {
          try {
            const file = await readPathAsFile(path);
            pendingFilePathMappings.set(file, path);
            loaded.push({ file, path });
          } catch (error) {
            console.error("Could not read", path, error);
          }
        }
        if (loaded.length === 0) return;

        // The workspace restores last session's copy of a file; opening the same
        // path again replaces that copy rather than listing the name twice.
        const openedPaths = new Set(loaded.map((entry) => entry.path.toLowerCase()));
        const staleIds = latest.current.fileStubs
          .filter((stub) => stub.localFilePath && openedPaths.has(stub.localFilePath.toLowerCase()))
          .map((stub) => stub.id);
        if (staleIds.length > 0) await latest.current.actions.removeFiles(staleIds);

        const added = await latest.current.addFiles(
          loaded.map((entry) => entry.file),
          { selectFiles: true },
        );
        // Link each opened file to its path so Save writes back to it.
        const pathByQuickKey = new Map(loaded.map(({ file, path }) => [createQuickKey(file), path]));
        for (const stirlingFile of added) {
          const path = pathByQuickKey.get(stirlingFile.quickKey);
          if (path) {
            latest.current.actions.updateStirlingFileStub(stirlingFile.fileId, {
              localFilePath: path,
              isDirty: false,
            });
          }
        }
      } catch (error) {
        console.error("Opening launch files failed", error);
      } finally {
        endIngest();
        draining.current = false;
      }
    };

    void drain();
    const unlisten = listen("files-changed", () => void drain());
    return () => {
      void unlisten.then((off) => off());
    };
  }, []);
}
