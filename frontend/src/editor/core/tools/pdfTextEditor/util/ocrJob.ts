// The one text-recognition run of the editor: pages are read one at a time, nearest the
// viewport first, and each becomes editable as soon as it is done. Kept outside React so it
// carries on while the panel that started it is not shown.

import { useSyncExternalStore } from "react";
import i18n from "i18next";
import type { EditorStore } from "@editor/tools/pdfTextEditor/store/EditorStore";
import { ensurePageRead } from "@editor/tools/pdfTextEditor/hooks/useDocumentLoader";
import { ocrImage } from "@editor/tools/pdfTextEditor/util/ocrEngine";
import {
  isOutlinedText,
  isUnreadScan,
  readPageWords,
  writeTextLayer,
} from "@editor/tools/pdfTextEditor/util/ocrPage";

export interface OcrJob {
  running: boolean;
  done: number;
  total: number;
  /** Why the last run left something unread; null when it did not. */
  message: string | null;
}

const IDLE: OcrJob = { running: false, done: 0, total: 0, message: null };
let job: OcrJob = IDLE;
let cancelled = false;
const listeners = new Set<() => void>();

function publish(next: OcrJob): void {
  job = next;
  for (const listener of listeners) listener();
}

export const useOcrJob = (): OcrJob =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    () => job,
  );

export function cancelOcr(): void {
  cancelled = true;
}

/** Recognise `only`, or every page that has no text to edit. */
export async function runOcr(
  store: EditorStore,
  language?: string,
  only?: number[],
): Promise<void> {
  const doc = store.document;
  if (!doc || job.running) return;
  cancelled = false;
  publish({ ...IDLE, running: true });
  const stopped = () => cancelled || store.document !== doc;
  let message: string | null = null;
  try {
    const pages =
      only ??
      store
        .getState()
        .pages.map((p) => p.pageIndex)
        .sort(
          (a, b) =>
            Number(store.isPageNearViewport(b)) -
            Number(store.isPageNearViewport(a)),
        );
    let blank = 0;
    for (const [done, pageIndex] of pages.entries()) {
      publish({ running: true, done, total: pages.length, message: null });
      // Lets the progress paint before the page is rasterised on this thread.
      await new Promise((resolve) => setTimeout(resolve, 0));
      if (stopped()) break;
      ensurePageRead(store, pageIndex);
      const snapshot = store.getState().pages[pageIndex];
      if (!only && !isUnreadScan(snapshot) && !isOutlinedText(snapshot))
        continue;
      const page = doc.page(pageIndex);
      const words = await readPageWords(doc, page, (image) =>
        ocrImage(image, language),
      );
      if (stopped()) break;
      if (words.length === 0) {
        blank++;
        continue;
      }
      const replaced = await writeTextLayer(doc, page, words);
      if (store.document !== doc) break;
      store.rereadPageText(pageIndex, replaced);
    }
    if (blank > 0)
      message = i18n.t("pdfTextEditor.ocr.nothingFound", {
        count: blank,
        defaultValue_one: "No text was found on {{count}} page.",
        defaultValue_other: "No text was found on {{count}} pages.",
      });
  } catch (err) {
    console.error(err);
    message = i18n.t("pdfTextEditor.ocr.failed", {
      reason: err instanceof Error ? err.message : String(err),
      defaultValue: "Text recognition failed: {{reason}}",
    });
  } finally {
    publish({ ...IDLE, message: store.document === doc ? message : null });
  }
}
