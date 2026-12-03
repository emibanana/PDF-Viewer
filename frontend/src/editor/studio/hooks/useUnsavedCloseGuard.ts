import { useEffect, useRef } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useAllFiles } from "@editor/contexts/FileContext";
import { isTauriRuntime } from "@editor/services/tauriFiles";
import { hasUnsavedWork } from "@editor/services/unsavedWork";
import { confirmLeaveUnsaved } from "@editor/services/unsavedPrompt";

/** Closing the window with unsaved changes offers to save, discard or keep working; clean windows close at once. */
export function useUnsavedCloseGuard(): void {
  const { fileStubs } = useAllFiles();
  const unsaved = useRef(false);
  // Edits an open editor has not committed yet are unsaved work too.
  unsaved.current = fileStubs.some((stub) => stub.isDirty) || hasUnsavedWork();

  useEffect(() => {
    if (!isTauriRuntime()) return;
    const appWindow = getCurrentWindow();
    const unlisten = appWindow.onCloseRequested(async (event) => {
      if (!unsaved.current) return;
      event.preventDefault();
      if (await confirmLeaveUnsaved(() => unsaved.current)) await appWindow.destroy();
    });
    return () => {
      void unlisten.then((off) => off());
    };
  }, []);
}
