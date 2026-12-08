import { useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import {
  findOpenByPath,
  setAlreadyOpenPrompt,
  setRevealElsewhere,
} from "@editor/services/alreadyOpen";
import { isTauriRuntime } from "@editor/services/tauriFiles";
import type { StirlingFileStub } from "@editor/types/fileContext";

/**
 * Tells the host which files this window has open, so opening one of them again,
 * from the OS or from another window, comes here and raises the prompt.
 */
export function useOpenFileRegistry(fileStubs: StirlingFileStub[]): void {
  const stubs = useRef(fileStubs);
  stubs.current = fileStubs;
  const paths = fileStubs.flatMap((stub) => stub.localFilePath ?? []);
  const key = JSON.stringify(paths);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    void invoke("report_open_files", { paths: JSON.parse(key) as string[] });
  }, [key]);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    setRevealElsewhere((path) =>
      invoke<boolean>("reveal_open_file", { path }).catch(() => false),
    );
    const unlisten = getCurrentWebviewWindow().listen<string>(
      "file-already-open",
      (event) => {
        const open = findOpenByPath(stubs.current, event.payload);
        if (open) setAlreadyOpenPrompt(open.id);
      },
    );
    return () => {
      void unlisten.then((off) => off());
    };
  }, []);
}
