// Studio build of core's externalImageEdit: inside the desktop app the image is
// written to a scratch file in the temp folder and opened with the system's image
// editor (Rust `external_edit_open`); in a plain browser core's save-picker
// version still runs. Same exports, so the text editor needs no change.

import { invoke } from "@tauri-apps/api/core";
import { readFile } from "@tauri-apps/plugin-fs";
import i18n from "i18next";
import { alert, dismissToast } from "@editor/components/toast";
import { isTauriRuntime } from "@editor/services/tauriFiles";
import {
  MAX_EDITED_BYTES,
  createChangeDetector,
  exceedsEditPixels,
  type ScratchState,
} from "@editor/services/externalEditWatch";
import * as core from "@editor-core/tools/pdfTextEditor/util/externalImageEdit";

export {
  encodeRgbaAsPng,
  type ExternalEditOutcome,
  type ExternalEditPixels,
  type ExternalEditWatch,
  type ExternalImageEditOptions,
} from "@editor-core/tools/pdfTextEditor/util/externalImageEdit";

const POLL_MS = 700;

export function isExternalImageEditSupported(): boolean {
  return isTauriRuntime() || core.isExternalImageEditSupported();
}

const text = (key: string, fallback: string): string => i18n.t(key, fallback);

const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

function showError(title: string, error?: unknown): void {
  alert({
    alertType: "error",
    title,
    body: error === undefined ? undefined : errorText(error),
    privateBody: true,
    durationMs: 8000,
  });
}

export async function startExternalImageEdit(
  options: core.ExternalImageEditOptions,
): Promise<core.ExternalEditOutcome> {
  if (!isTauriRuntime()) return core.startExternalImageEdit(options);

  const { pixels } = options;
  if (exceedsEditPixels(pixels.width, pixels.height)) {
    showError(
      text(
        "pdfTextEditor.externalEdit.tooLarge",
        "This image is too large to edit in another app. Replace it with a file instead.",
      ),
    );
    return { status: "failed", error: new Error("image too large") };
  }

  let path: string;
  let baseline: ScratchState;
  try {
    const png = await core.encodeRgbaAsPng(pixels);
    path = await invoke<string>("external_edit_open", png);
    baseline = await invoke<ScratchState>("file_disk_state", { path });
  } catch (error) {
    showError(
      text(
        "pdfTextEditor.externalEdit.openFailed",
        "Could not open an image editor. Check that Windows has an app set for PNG images.",
      ),
      error,
    );
    return { status: "failed", error };
  }

  return {
    status: "watching",
    watch: watchScratchFile(path, baseline, options),
  };
}

function watchScratchFile(
  path: string,
  baseline: ScratchState,
  options: core.ExternalImageEditOptions,
): core.ExternalEditWatch {
  const fileName = path.split(/[\\/]/).pop() ?? path;
  const detector = createChangeDetector(baseline);
  let stopped = false;
  let polling = false;

  const toastId = alert({
    alertType: "neutral",
    title: text("pdfTextEditor.externalEdit.editing", "Editing in another app"),
    body: text(
      "pdfTextEditor.externalEdit.editingBody",
      "Save the image there to update the page.",
    ),
    isPersistentPopup: true,
    expandable: false,
    buttonText: text("pdfTextEditor.externalEdit.stop", "Stop editing"),
    buttonCallback: () => stop(),
  });

  function stop(): void {
    if (stopped) return;
    stopped = true;
    clearInterval(timer);
    window.removeEventListener("pagehide", stop);
    dismissToast(toastId);
    void invoke("external_edit_cleanup", { path }).catch(() => undefined);
  }

  async function readEdited(): Promise<void> {
    const bytes = await readFile(path);
    if (bytes.length > MAX_EDITED_BYTES) {
      showError(
        text(
          "pdfTextEditor.externalEdit.fileTooLarge",
          "The saved image is too large to place on the page.",
        ),
      );
      return;
    }
    if (!stopped) options.onChange(bytes);
  }

  async function poll(): Promise<void> {
    // A read slower than the interval must not stack up behind itself.
    if (stopped || polling) return;
    polling = true;
    try {
      const state = await invoke<ScratchState>("file_disk_state", { path });
      const verdict = detector.observe(state);
      if (verdict === "lost") {
        stop();
        showError(
          text(
            "pdfTextEditor.externalEdit.fileLost",
            "The image file was removed, so editing stopped.",
          ),
        );
      } else if (verdict === "read") {
        await readEdited();
      }
    } catch (error) {
      options.onError?.(error);
      showError(
        text(
          "pdfTextEditor.externalEdit.readFailed",
          "Could not read the edited image.",
        ),
        error,
      );
    } finally {
      polling = false;
    }
  }

  const timer = setInterval(() => void poll(), POLL_MS);
  window.addEventListener("pagehide", stop);
  return { fileName, stop };
}
