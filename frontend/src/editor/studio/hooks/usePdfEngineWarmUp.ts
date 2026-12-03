import { useEffect } from "react";
import { startEagerWasmCompilation } from "@editor/services/wasmPrecompiler";

/**
 * This app exists to open PDFs, so the PDFium WASM download and compile and the viewer's lazy
 * chunk start as soon as the app mounts instead of when a document is added: a file passed on the
 * command line is read and added meanwhile, and the first open no longer waits for them. Upstream
 * waits for a document because a hosted page may never open one.
 */
export function usePdfEngineWarmUp(): void {
  useEffect(() => {
    startEagerWasmCompilation();
    void import("@editor/components/viewer/Viewer").catch(() => {});
  }, []);
}
