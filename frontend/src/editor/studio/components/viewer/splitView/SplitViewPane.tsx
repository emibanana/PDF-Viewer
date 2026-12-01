import { useEffect, useLayoutEffect, useRef, useState, type DragEvent } from "react";
import { useTranslation } from "react-i18next";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { useFileHandler } from "@editor/hooks/useFileHandler";
import { useDropzoneFiles } from "@editor/hooks/useDropzoneFiles";
import { holdViewerJump } from "@editor/services/viewerJumpHold";
import { beginDroppedPathLookup } from "@editor/services/droppedFilePaths";
import { isPdfFile } from "@editor/utils/fileUtils";
import { alert } from "@editor/components/toast";
import { pdfWorkerManager } from "@editor/services/pdfWorkerManager";
import { registerSplitPaneControls } from "@editor/services/splitView/splitPaneControls";
import { setSplitActivePane, setSplitFile, setSplitReadout, useSplitView } from "@editor/services/splitView/splitViewStore";
import { useSplitScrollSync } from "@editor/components/viewer/splitView/useSplitScrollSync";
import { useMarkupDockLayout } from "@editor/components/viewer/markups/useMarkupDockLayout";
import { useSplitDocument } from "@editor/components/viewer/splitView/useSplitChoices";
import { SplitDropOverlay } from "@editor/components/viewer/splitView/SplitDropOverlay";
import { SplitPage } from "@editor/components/viewer/splitView/SplitPage";
import "@editor/components/viewer/splitView/SplitViewPane.css";

/** The viewer insets its pages by 3.5rem (LocalEmbedPDF `viewportGap`); the pane matches it so the two columns line up. */
const PAGE_INSET_REM = 3.5;
const WIDTH_STEP = 16;
/** Gap left above a page the bar jumps to, so its edge is not flush with the pane. */
const JUMP_MARGIN = 8;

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

/** The 1-based page at the top third of the pane's viewport. */
function pageAtTop(body: HTMLElement): number {
  const line = body.getBoundingClientRect().top + body.clientHeight / 3;
  let current = 1;
  for (const element of body.querySelectorAll<HTMLElement>("[data-split-page-index]")) {
    if (element.getBoundingClientRect().top > line) break;
    current = Number(element.dataset.splitPageIndex) + 1;
  }
  return current;
}

const isFileDrag = (event: DragEvent<HTMLElement>) => event.dataTransfer.types.includes("Files");

/**
 * The second document of the split view: a read-only column of pages to the right of the viewer.
 * It has no chrome of its own: the split view's shared bar drives its paging, zoom and rotation,
 * and a PDF dropped on it opens here rather than in the viewer. It does not edit; to mark up the
 * document shown here, open it in the viewer.
 * `mainRoot` is the element that contains the viewer, whose scroll container it follows.
 */
export function SplitViewPane({ mainRoot }: { mainRoot: HTMLElement | null }) {
  const { t } = useTranslation();
  const split = useSplitView();
  const { choices, shown } = useSplitDocument();
  const { bottomPx } = useMarkupDockLayout();
  const { addFiles } = useFileHandler();
  const getDropzoneFiles = useDropzoneFiles();
  const bodyRef = useRef<HTMLDivElement>(null);
  const scrollRatioRef = useRef(0);
  const [fitWidth, setFitWidth] = useState(0);
  const [dropTarget, setDropTarget] = useState(false);
  const { pdf, sizes, error } = useDocumentSizes(shown?.file ?? null);
  const cssWidth = Math.round(fitWidth * split.zoom);

  useEffect(() => {
    const body = bodyRef.current;
    if (!body) return undefined;
    const observer = new ResizeObserver(([entry]) => {
      const inset = PAGE_INSET_REM * parseFloat(getComputedStyle(document.documentElement).fontSize);
      const next = Math.floor((entry.contentRect.width - inset * 2) / WIDTH_STEP) * WIDTH_STEP;
      setFitWidth(Math.max(next, 0));
    });
    observer.observe(body);
    return () => observer.disconnect();
  }, []);

  useSplitScrollSync({ enabled: split.sync && sizes.length > 0, mainRoot, paneRef: bodyRef });

  const layoutRef = useRef({ sizes, cssWidth, rotation: split.rotation });
  layoutRef.current = { sizes, cssWidth, rotation: split.rotation };

  useEffect(() => {
    const body = bodyRef.current;
    if (!body) return undefined;
    let frame = 0;
    const publish = () => {
      frame = 0;
      const { sizes: pageSizes, cssWidth: width, rotation } = layoutRef.current;
      const page = pageAtTop(body);
      const size = pageSizes[page - 1];
      const naturalWidth = size ? (rotation % 180 === 0 ? size.width : size.height) : 0;
      setSplitReadout({
        page,
        pageCount: pageSizes.length,
        percent: naturalWidth > 0 ? Math.round((width / naturalWidth) * 100) : 100,
      });
    };
    const onScroll = () => {
      scrollRatioRef.current = body.scrollTop / Math.max(body.scrollHeight, 1);
      if (!frame) frame = requestAnimationFrame(publish);
    };
    body.addEventListener("scroll", onScroll, { passive: true });
    publish();
    return () => {
      cancelAnimationFrame(frame);
      body.removeEventListener("scroll", onScroll);
    };
  }, [sizes, cssWidth, split.rotation]);

  // Zoom and rotation change the column's height; keeping the same share of it above the top
  // edge keeps the reader on the same part of the document.
  const firstLayout = useRef(true);
  useLayoutEffect(() => {
    if (firstLayout.current) {
      firstLayout.current = false;
      return;
    }
    const body = bodyRef.current;
    if (body) body.scrollTop = scrollRatioRef.current * body.scrollHeight;
  }, [split.zoom, split.rotation]);

  useEffect(
    () =>
      registerSplitPaneControls({
        goToPage: (page) => {
          const body = bodyRef.current;
          const element = body?.querySelector<HTMLElement>(`[data-split-page-index="${page - 1}"]`);
          if (!body || !element) return;
          body.scrollTop += element.getBoundingClientRect().top - body.getBoundingClientRect().top - JUMP_MARGIN;
        },
      }),
    [],
  );

  const reportFailure = (cause: unknown, count: number) =>
    alert({
      alertType: "error",
      title:
        count === 1
          ? t("workbench.dropFailedSingle", "Your file couldn't be added")
          : t("workbench.dropFailedSome", "{{failed}} of your files couldn't be added", { failed: count }),
      body: cause instanceof Error ? cause.message : undefined,
      expandable: false,
      durationMs: 5000,
    });

  // The workbench takes a drop anywhere and opens the file in the viewer; this pane keeps the
  // events to itself so the file opens here instead.
  const onDragOver = (event: DragEvent<HTMLElement>) => {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "copy";
    setDropTarget(true);
  };
  const onDragLeave = (event: DragEvent<HTMLElement>) => {
    if (!isFileDrag(event)) return;
    event.stopPropagation();
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropTarget(false);
  };
  const onDrop = async (event: DragEvent<HTMLElement>) => {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    event.stopPropagation();
    setDropTarget(false);
    const pathLookup = beginDroppedPathLookup(event.dataTransfer);
    const files = (await getDropzoneFiles(event)).filter((item): item is File => item instanceof File);
    if (files.length === 0) return;
    pathLookup.link(files);
    const releaseViewer = holdViewerJump();
    try {
      const added = await addFiles(files, { selectFiles: false });
      const pdfs = files.filter(isPdfFile);
      const opened = added.find((file) => isPdfFile(file));
      // A file already open is not added again, so it is found among the open ones.
      const existing = pdfs.length
        ? choices.find((choice) => choice.name === pdfs[0].name && choice.file.size === pdfs[0].size)
        : undefined;
      const id = opened?.fileId ?? existing?.id;
      if (id) setSplitFile(id);
    } catch (cause) {
      reportFailure(cause, files.length);
    } finally {
      releaseViewer();
    }
  };

  return (
    <aside
      className="split-pane"
      // The Markups List sits under the viewer only; ending here too keeps both scroll areas the same height.
      style={{ height: `calc(100% - ${bottomPx}px)` }}
      data-testid="split-view-pane"
      aria-label={t("splitView.title", "Split view")}
      onPointerEnter={() => setSplitActivePane("split")}
      onPointerDown={() => setSplitActivePane("split")}
      onDragEnter={onDragOver}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <div className="split-pane__body" ref={bodyRef} data-split-viewport>
        {!shown && <p className="split-pane__hint">{t("splitView.needSecond", "Open a second PDF to compare it here.")}</p>}
        {error && <p className="split-pane__hint">{t("splitView.failed", "This file could not be shown.")}</p>}
        {pdf &&
          cssWidth > 0 &&
          sizes.map((size, index) => (
            <SplitPage
              key={`${shown?.id}:${index}`}
              pdf={pdf}
              index={index}
              size={size}
              cssWidth={cssWidth}
              rotation={split.rotation}
            />
          ))}
      </div>
      {dropTarget && <SplitDropOverlay />}
    </aside>
  );
}
