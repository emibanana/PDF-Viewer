import { useEffect, useRef } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useAllFiles } from "@editor/contexts/FileContext";
import { isTauriRuntime } from "@editor/services/tauriFiles";
import { hasUnsavedWork } from "@editor/services/unsavedWork";
import { confirmLeaveUnsaved } from "@editor/services/unsavedPrompt";

/**
 * Closing the window with unsaved changes offers to save, discard or keep working; clean windows
 * close at once. The answer is worked out when the window asks to close, never cached from a
 * render: an annotation edit lives in the viewer's refs and re-renders nothing here.
 */
export function useUnsavedCloseGuard(): void {
  const { fileStubs } = useAllFiles();
  const stubsRef = useRef(fileStubs);
  stubsRef.current = fileStubs;

  useEffect(() => {
    if (!isTauriRuntime()) return;
    // Edits an open editor has not committed yet are unsaved work too.
    const isUnsaved = () => stubsRef.current.some((stub) => stub.isDirty) || hasUnsavedWork();
    const appWindow = getCurrentWindow();
    const unlisten = appWindow.onCloseRequested(async (event) => {
      if (!isUnsaved()) return;
      event.preventDefault();
      if (await confirmLeaveUnsaved(isUnsaved)) await appWindow.destroy();
    });
    return () => {
      void unlisten.then((off) => off());
    };
  }, []);
}
