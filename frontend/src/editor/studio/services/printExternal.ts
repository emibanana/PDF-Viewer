import { invoke } from "@tauri-apps/api/core";
import { isTauriRuntime } from "@editor/services/tauriFiles";
import { isMacLike } from "@editor/utils/hotkeys";

/** WKWebView cannot print the PDF engine's hidden frame, so on a Mac the pages open in Preview. */
export const printsExternally = (): boolean => isMacLike() && isTauriRuntime();

/** Opens a copy of the pages in Preview, where Cmd+P prints them. */
export async function printPdfExternally(bytes: ArrayBuffer): Promise<void> {
  await invoke("print_pdf_external", new Uint8Array(bytes));
}
