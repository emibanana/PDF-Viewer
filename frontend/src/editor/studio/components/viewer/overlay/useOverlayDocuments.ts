import { useEffect, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { useViewer } from "@editor/contexts/ViewerContext";
import { pdfWorkerManager } from "@editor/services/pdfWorkerManager";
import { useOverlay } from "@editor/services/overlay/overlayStore";
import { useSplitChoices, type SplitChoice } from "@editor/components/viewer/splitView/useSplitChoices";

export interface OverlayDocuments {
  /** The open PDFs the overlay can lay over the viewer's, the viewer's own included. */
  choices: SplitChoice[];
  /** The viewer's document. */
  current: SplitChoice | null;
  /** The document laid over it: the one chosen, else the first open PDF that is not the viewer's. */
  other: SplitChoice | null;
}

export function useOverlayDocuments(): OverlayDocuments {
  const { fileId } = useOverlay();
  const choices = useSplitChoices();
  const { activeFileId } = useViewer();
  const viewerFileId = activeFileId ?? choices[0]?.id ?? null;
  const current = choices.find((choice) => choice.id === viewerFileId) ?? null;
  const other =
    choices.find((choice) => choice.id === fileId) ?? choices.find((choice) => choice.id !== viewerFileId) ?? null;
  return { choices, current, other };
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
