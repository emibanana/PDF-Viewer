import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { pdfWorkerManager } from "@editor/services/pdfWorkerManager";
import { useViewer } from "@editor/contexts/ViewerContext";
import { registerSplitPaneControls } from "@editor/services/splitView/splitPaneControls";
import {
  getSplitViewState,
  isSplitPaneZoomEcho,
  markSplitPaneZoomed,
  setSplitActivePane,
  setSplitFile,
  setSplitReadout,
  setSplitZoom,
  useSplitView,
  zoomSplitBy,
} from "@editor/services/splitView/splitViewStore";
import { usePaneNavigation } from "@editor/components/viewer/splitView/usePaneNavigation";
import { useSplitScrollSync } from "@editor/components/viewer/splitView/useSplitScrollSync";
import { useMarkupDockLayout } from "@editor/components/viewer/markups/useMarkupDockLayout";
import { useSplitDocument } from "@editor/components/viewer/splitView/useSplitChoices";
import { usePdfDocument } from "@editor/components/viewer/overlay/useOverlayDocuments";
import { SplitDropOverlay } from "@editor/components/viewer/splitView/SplitDropOverlay";
import { SplitPage } from "@editor/components/viewer/splitView/SplitPage";
import { usePaneFileDrop } from "@editor/components/viewer/splitView/usePaneFileDrop";
import "@editor/components/viewer/splitView/SplitViewPane.css";

/** The viewer insets its pages by 3.5rem (LocalEmbedPDF `viewportGap`); the pane matches it so the two columns line up. */
const PAGE_INSET_REM = 3.5;
const WIDTH_STEP = 16;
/** Gap left above a page the bar jumps to, so its edge is not flush with the pane. */
const JUMP_MARGIN = 8;
/** Wheel steps settle for this long before the viewer is asked to follow, so it zooms once rather than every frame. */
const MIRROR_DELAY_MS = 120;
/** How long after the viewer was zoomed to match the pane its scroll is left alone, before it is realigned. */
const REALIGN_DELAY_MS = 550;
/** Quiet time after the viewer's last zoom notification before the pane reads its final zoom. */
const SETTLE_DELAY_MS = 250;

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

/**
 * The second document of the split view: a read-only column of pages to the right of the viewer.
 * It has no chrome of its own: the split view's shared bar drives its paging, zoom and rotation,
 * and a PDF dropped on it opens here rather than in the viewer. It does not edit; to mark up the
 * document shown here, open it in the viewer. With the difference view on, each page shows what
 * differs from the same page of the viewer's document as saved, not its unsaved edits.
 * `mainRoot` is the element that contains the viewer, whose scroll container it follows.
 */
export function SplitViewPane({ mainRoot }: { mainRoot: HTMLElement | null }) {
  const { t } = useTranslation();
  const split = useSplitView();
  const viewer = useViewer();
  // The viewer context hands out new function identities as it renders; effects below must not re-run on them.
  const viewerRef = useRef(viewer);
  viewerRef.current = viewer;
  const { choices, viewerFileId, shown } = useSplitDocument();
  const { bottomPx } = useMarkupDockLayout();
  const bodyRef = useRef<HTMLDivElement>(null);
  const scrollRatioRef = useRef(0);
  const [fitWidth, setFitWidth] = useState(0);
  const { dropTarget, handlers: dropHandlers } = usePaneFileDrop(choices, setSplitFile);
  const { pdf, sizes, error } = useDocumentSizes(shown?.file ?? null);
  const viewerFile = split.diff ? (choices.find((choice) => choice.id === viewerFileId)?.file ?? null) : null;
  const { pdf: viewerPdf } = usePdfDocument(viewerFile);
  const diffReady = split.diff && !!viewerPdf;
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

  const alignMainToPane = useSplitScrollSync({ enabled: split.sync && sizes.length > 0, mainRoot, paneRef: bodyRef });

  const layoutRef = useRef({ sizes, cssWidth, fitWidth, zoom: split.zoom, rotation: split.rotation });
  layoutRef.current = { sizes, cssWidth, fitWidth, zoom: split.zoom, rotation: split.rotation };

  /** The width of the page at the top edge, unscaled and as turned: what 100% means in both panes. */
  const naturalWidthAtTop = useCallback(() => {
    const body = bodyRef.current;
    const { sizes: pageSizes, rotation } = layoutRef.current;
    const size = body ? pageSizes[pageAtTop(body) - 1] : undefined;
    return size ? (rotation % 180 === 0 ? size.width : size.height) : 0;
  }, []);

  // Linked, the pane shows the same zoom as the viewer: the viewer's changes land here as a percent...
  const matchViewerPercent = useCallback(
    (percent: number) => {
      const natural = naturalWidthAtTop();
      const { fitWidth: fit, zoom } = layoutRef.current;
      if (!natural || !fit) return;
      const next = ((percent / 100) * natural) / fit;
      if (Math.abs(next - zoom) > zoom * 0.005) setSplitZoom(next);
    },
    [naturalWidthAtTop],
  );
  const settleTimer = useRef(0);
  useEffect(() => {
    const unregister = viewerRef.current.registerImmediateZoomUpdate((percent) => {
      if (!getSplitViewState().sync || isSplitPaneZoomEcho()) return;
      matchViewerPercent(percent);
      // The notifications run ahead of the viewer's own glide; once it settles, take its final value.
      window.clearTimeout(settleTimer.current);
      settleTimer.current = window.setTimeout(() => {
        if (getSplitViewState().sync && !isSplitPaneZoomEcho()) {
          matchViewerPercent(viewerRef.current.getZoomState().zoomPercent || percent);
        }
      }, SETTLE_DELAY_MS);
    });
    return () => {
      unregister();
      window.clearTimeout(settleTimer.current);
    };
  }, [matchViewerPercent]);
  // ...and on opening, on a new document or on linking again, the pane takes the viewer's zoom as it stands.
  const ready = sizes.length > 0 && fitWidth > 0;
  useEffect(() => {
    if (split.sync && ready) matchViewerPercent(viewerRef.current.getZoomState().zoomPercent || 100);
  }, [split.sync, ready, shown?.id, matchViewerPercent]);

  // ...and the pane's own wheel zoom is handed to the viewer once the glide has settled.
  const mirrorTimer = useRef(0);
  const realignTimer = useRef(0);
  const mirrorToViewer = useCallback(() => {
    markSplitPaneZoomed();
    if (!getSplitViewState().sync) return;
    window.clearTimeout(mirrorTimer.current);
    mirrorTimer.current = window.setTimeout(() => {
      const natural = naturalWidthAtTop();
      if (!natural) return;
      markSplitPaneZoomed();
      viewerRef.current.zoomActions.setZoomLevel(layoutRef.current.cssWidth / natural);
      window.clearTimeout(realignTimer.current);
      realignTimer.current = window.setTimeout(alignMainToPane, REALIGN_DELAY_MS);
    }, MIRROR_DELAY_MS);
  }, [naturalWidthAtTop, alignMainToPane]);
  useEffect(
    () => () => {
      window.clearTimeout(mirrorTimer.current);
      window.clearTimeout(realignTimer.current);
    },
    [],
  );
  usePaneNavigation(bodyRef, zoomSplitBy, mirrorToViewer);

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

  return (
    <aside
      className="split-pane"
      // The Markups List sits under the viewer only; ending here too keeps both scroll areas the same height.
      style={{ height: `calc(100% - ${bottomPx}px)` }}
      data-testid="split-view-pane"
      aria-label={t("splitView.title", "Split view")}
      onPointerEnter={() => setSplitActivePane("split")}
      onPointerDown={() => setSplitActivePane("split")}
      {...dropHandlers}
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
              against={diffReady ? viewerPdf : null}
            />
          ))}
      </div>
      {dropTarget && <SplitDropOverlay />}
    </aside>
  );
}
