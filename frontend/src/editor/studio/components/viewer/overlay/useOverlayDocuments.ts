import { useEffect, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { useViewer } from "@editor/contexts/ViewerContext";
import { pdfWorkerManager } from "@editor/services/pdfWorkerManager";
import { useOverlay } from "@editor/services/overlay/overlayStore";
import { useSplitChoices, type SplitChoice } from "@editor/components/viewer/splitView/useSplitChoices";

export interface OverlayDocuments {
  /** The open PDFs the overlay can compare. */
  choices: SplitChoice[];
  /** File 1, the base: the one chosen, else the viewer's own. */
  a: SplitChoice | null;
  /** File 2, laid over it: the one chosen, else the first open PDF that is not file 1. */
  b: SplitChoice | null;
}

export function useOverlayDocuments(): OverlayDocuments {
  const { fileA, fileB } = useOverlay();
  const choices = useSplitChoices();
  const { activeFileId } = useViewer();
  const a =
    choices.find((choice) => choice.id === fileA) ??
    choices.find((choice) => choice.id === activeFileId) ??
    choices[0] ??
    null;
  const b = choices.find((choice) => choice.id === fileB) ?? choices.find((choice) => choice.id !== a?.id) ?? null;
  return { choices, a, b };
}

/**
 * The file opened in pdf.js, or null while it loads or after it failed. The document is
 * destroyed when the file changes or the caller unmounts: pdf.js holds the bytes and a worker
 * slot until then.
 */
export function usePdfDocument(file: File | null): { pdf: PDFDocumentProxy | null; error: boolean } {
  const [loaded, setLoaded] = useState<{ file: File; pdf: PDFDocumentProxy } | null>(null);
  const [failed, setFailed] = useState<File | null>(null);

  useEffect(() => {
    if (!file) return undefined;
    let cancelled = false;
    let opened: PDFDocumentProxy | null = null;
    void (async () => {
      try {
        const bytes = await file.arrayBuffer();
        const pdf = await pdfWorkerManager.createDocument(bytes, { openTimeoutMs: 30_000 });
        if (cancelled) {
          await pdfWorkerManager.destroyDocument(pdf);
          return;
        }
        opened = pdf;
        setLoaded({ file, pdf });
      } catch {
        if (!cancelled) setFailed(file);
      }
    })();
    return () => {
      cancelled = true;
      setLoaded(null);
      setFailed(null);
      if (opened) void pdfWorkerManager.destroyDocument(opened);
    };
  }, [file]);

  return { pdf: loaded && loaded.file === file ? loaded.pdf : null, error: !!file && failed === file };
}
