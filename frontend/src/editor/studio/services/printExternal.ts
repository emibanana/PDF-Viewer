import { invoke } from "@tauri-apps/api/core";
import { isTauriRuntime } from "@editor/services/tauriFiles";
import { isLinuxDesktop, isMacLike } from "@editor/utils/hotkeys";

/** WebKit cannot print the PDF engine's hidden frame, so on macOS and Linux another app prints the pages. */
export const printsExternally = (): boolean => (isMacLike() || isLinuxDesktop()) && isTauriRuntime();

/** Opens a copy of the pages in Preview on macOS, or the default PDF app on Linux, to print from there. */
export async function printPdfExternally(bytes: ArrayBuffer): Promise<void> {
  await invoke("print_pdf_external", new Uint8Array(bytes));
}
