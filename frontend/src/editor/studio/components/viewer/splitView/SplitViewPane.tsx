import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { ActionIcon } from "@editor/ui/ActionIcon";
import { Icon } from "@editor/ui/Icon";
import { useAllFiles } from "@editor/contexts/FileContext";
import { useViewer } from "@editor/contexts/ViewerContext";
import { isPdfFile } from "@editor/utils/fileUtils";
import { pdfWorkerManager } from "@editor/services/pdfWorkerManager";
import { closeSplitView, setSplitFile, setSplitSync, useSplitView } from "@editor/services/splitView/splitViewStore";
import { useSplitScrollSync } from "@editor/components/viewer/splitView/useSplitScrollSync";
import { SplitPage } from "@editor/components/viewer/splitView/SplitPage";
import "@editor/components/viewer/splitView/SplitViewPane.css";

const PAGE_PADDING = 24;
const WIDTH_STEP = 16;

interface PageSize {
  width: number;
  height: number;
}

/** The pages of a document at scale 1, or null while it loads. */
function useDocumentSizes(file: File | null): { pdf: PDFDocumentProxy | null; sizes: PageSize[]; error: boolean } {
  const [loaded, setLoaded] = useState<{ file: File; pdf: PDFDocumentProxy; sizes: PageSize[] } | null>(null);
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
        const sizes: PageSize[] = [];
        for (let number = 1; number <= pdf.numPages; number++) {
          const page = await pdf.getPage(number);
          const viewport = page.getViewport({ scale: 1 });
          sizes.push({ width: viewport.width, height: viewport.height });
          page.cleanup();
        }
        if (!cancelled) setLoaded({ file, pdf, sizes });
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

  const current = loaded && loaded.file === file ? loaded : null;
  return { pdf: current?.pdf ?? null, sizes: current?.sizes ?? [], error: !!file && failed === file };
}

/**
 * The second document of the split view: a read-only column of pages to the right of the viewer.
 * It does not edit; to mark up the document shown here, open it in the viewer from the list.
 * `mainRoot` is the element that contains the viewer, whose scroll container it follows.
 */
export function SplitViewPane({ mainRoot }: { mainRoot: HTMLElement | null }) {
  const { t } = useTranslation();
  const split = useSplitView();
  const { files, fileStubs } = useAllFiles();
  const { activeFileId } = useViewer();
  const bodyRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);

  const choices = useMemo(
    () =>
      files.flatMap((file, index) => {
        const stub = fileStubs[index];
        return stub && isPdfFile(file) ? [{ id: stub.id, name: stub.name, file }] : [];
      }),
    [files, fileStubs],
  );
  const viewerFileId = activeFileId ?? choices[0]?.id ?? null;
  const shown = choices.find((choice) => choice.id === split.fileId) ?? choices.find((choice) => choice.id !== viewerFileId) ?? null;
  const { pdf, sizes, error } = useDocumentSizes(shown?.file ?? null);

  useEffect(() => {
    const body = bodyRef.current;
    if (!body) return undefined;
    const observer = new ResizeObserver(([entry]) => {
      const next = Math.floor((entry.contentRect.width - PAGE_PADDING * 2) / WIDTH_STEP) * WIDTH_STEP;
      setWidth(Math.max(next, 0));
    });
    observer.observe(body);
    return () => observer.disconnect();
  }, []);

  useSplitScrollSync({ enabled: split.sync && sizes.length > 0, mainRoot, paneRef: bodyRef });

  return (
    <aside className="split-pane" data-testid="split-view-pane" aria-label={t("splitView.title", "Split view")}>
      <div className="split-pane__bar">
        <select
          className="split-pane__select"
          value={shown?.id ?? ""}
          onChange={(event) => setSplitFile(event.target.value || null)}
          aria-label={t("splitView.file", "Document in the second pane")}
          data-testid="split-view-file"
        >
          {choices.map((choice) => (
            <option key={choice.id} value={choice.id} disabled={choice.id === viewerFileId}>
              {choice.name}
            </option>
          ))}
        </select>
        <ActionIcon
          variant="tertiary"
          accent={split.sync ? "brand" : "neutral"}
          size="sm"
          aria-pressed={split.sync}
          aria-label={t("splitView.sync", "Scroll both together")}
          title={t("splitView.sync", "Scroll both together")}
          onClick={() => setSplitSync(!split.sync)}
          data-testid="split-view-sync"
        >
          <Icon name="link" size="1rem" />
        </ActionIcon>
        <ActionIcon
          variant="tertiary"
          accent="neutral"
          size="sm"
          aria-label={t("splitView.close", "Close split view")}
          title={t("splitView.close", "Close split view")}
          onClick={closeSplitView}
          data-testid="split-view-close"
        >
          <Icon name="x" size="1rem" />
        </ActionIcon>
      </div>
      <div className="split-pane__body" ref={bodyRef} data-split-viewport>
        {!shown && <p className="split-pane__hint">{t("splitView.needSecond", "Open a second PDF to compare it here.")}</p>}
        {error && <p className="split-pane__hint">{t("splitView.failed", "This file could not be shown.")}</p>}
        {pdf &&
          width > 0 &&
          sizes.map((size, index) => (
            <SplitPage key={`${shown?.id}:${index}`} pdf={pdf} index={index} size={size} cssWidth={width} />
          ))}
      </div>
    </aside>
  );
}
