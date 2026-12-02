import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ADDED_COLOUR, REMOVED_COLOUR } from "@editor/services/overlay/overlayComposite";
import { setOverlayFile, setOverlayReadout, useOverlay } from "@editor/services/overlay/overlayStore";
import { useMarkupDockLayout } from "@editor/components/viewer/markups/useMarkupDockLayout";
import { useViewerPage } from "@editor/components/viewer/markups/useViewerPage";
import { SplitDropOverlay } from "@editor/components/viewer/splitView/SplitDropOverlay";
import { usePaneFileDrop } from "@editor/components/viewer/splitView/usePaneFileDrop";
import { useOverlayDocuments, usePdfDocument } from "@editor/components/viewer/overlay/useOverlayDocuments";
import { framePixels, useOverlayRender, type PagePair } from "@editor/components/viewer/overlay/useOverlayRender";
import "@editor/components/viewer/splitView/SplitViewPane.css";
import "@editor/components/viewer/overlay/OverlayPane.css";

/** Matches `.overlay-pane__body`'s padding, so a page at fit width does not need a horizontal scrollbar. */
const BODY_INSET_PX = 24;
const WIDTH_STEP = 16;

interface PageSize {
  width: number;
  height: number;
}

const rgb = (colour: readonly number[]) => `rgb(${colour.join(",")})`;

function Swatch({ colour, label }: { colour: string; label: string }) {
  return (
    <span className="overlay-legend__item">
      <span className="overlay-legend__swatch" style={{ background: colour }} />
      {label}
    </span>
  );
}

/**
 * The overlay compare: one page of the viewer's document and one of a second open document,
 * composited on one canvas beside the viewer. The pair follows the viewer's page; the overlay bar
 * picks the second document's page, the colours and the nudge. A PDF dropped here becomes the
 * second document. Read-only: it draws the files as saved, without the viewer's unsaved edits.
 */
export function OverlayPane() {
  const { t } = useTranslation();
  const overlay = useOverlay();
  const { choices, current, other } = useOverlayDocuments();
  const { bottomPx } = useMarkupDockLayout();
  const { pageIndex } = useViewerPage();
  const currentDoc = usePdfDocument(current?.file ?? null);
  const otherDoc = usePdfDocument(other?.file ?? null);
  const { dropTarget, handlers: dropHandlers } = usePaneFileDrop(choices, setOverlayFile);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  const [fitWidth, setFitWidth] = useState(0);
  const [pageSize, setPageSize] = useState<PageSize | null>(null);

  useEffect(() => {
    const body = bodyRef.current;
    if (!body) return undefined;
    const observer = new ResizeObserver(([entry]) => {
      const next = Math.floor((entry.contentRect.width - BODY_INSET_PX) / WIDTH_STEP) * WIDTH_STEP;
      setFitWidth(Math.max(next, 0));
    });
    observer.observe(body);
    return () => observer.disconnect();
  }, []);

  const currentPdf = currentDoc.pdf;
  const otherPdf = otherDoc.pdf;
  const currentPage = currentPdf ? Math.min(pageIndex + 1, currentPdf.numPages) : 0;
  const otherPage = otherPdf ? Math.min(Math.max(currentPage + overlay.pageShift, 1), otherPdf.numPages) : 0;
  const pair = useMemo<PagePair | null>(
    () => (currentPdf && otherPdf && currentPage > 0 ? { current: currentPdf, currentPage, other: otherPdf, otherPage } : null),
    [currentPdf, currentPage, otherPdf, otherPage],
  );

  useEffect(() => {
    setPageSize(null);
    if (!currentPdf || currentPage < 1) return undefined;
    let cancelled = false;
    void currentPdf
      .getPage(currentPage)
      .then((page) => {
        const viewport = page.getViewport({ scale: 1 });
        if (!cancelled) setPageSize({ width: viewport.width, height: viewport.height });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [currentPdf, currentPage]);

  const cssWidth = Math.round(fitWidth * overlay.zoom);
  const cssHeight = pageSize ? Math.round((cssWidth * pageSize.height) / pageSize.width) : 0;
  const pixels = framePixels(cssWidth, cssHeight, window.devicePixelRatio || 1);
  const { busy, failed } = useOverlayRender(canvas, pageSize ? pair : null, pixels.width, pixels.height, overlay);

  useEffect(() => {
    setOverlayReadout({
      percent: pageSize ? Math.round((cssWidth / pageSize.width) * 100) : 100,
      otherPageCount: otherPdf?.numPages ?? 0,
    });
  }, [cssWidth, pageSize, otherPdf]);

  const viewerSide = { name: current?.name ?? "", page: currentPage };
  const otherSide = { name: other?.name ?? "", page: otherPage };
  const [oldSide, newSide] = overlay.swapped ? [viewerSide, otherSide] : [otherSide, viewerSide];
  const hint = !other
    ? t("overlay.needSecond", "Open a second PDF to lay it over this one.")
    : currentDoc.error || otherDoc.error || failed
      ? t("overlay.failed", "These pages could not be shown.")
      : null;

  return (
    <aside
      className="split-pane overlay-pane"
      style={{ height: `calc(100% - ${bottomPx}px)` }}
      data-testid="overlay-pane"
      aria-label={t("overlay.title", "Overlay pages")}
      {...dropHandlers}
    >
      {other && (
        <div className="overlay-legend" data-testid="overlay-legend">
          {overlay.mode === "perFile" ? (
            <>
              <Swatch colour={overlay.oldColour} label={t("overlay.oldLayer", "Old: {{name}}, page {{page}}", oldSide)} />
              <Swatch colour={overlay.newColour} label={t("overlay.newLayer", "New: {{name}}, page {{page}}", newSide)} />
            </>
          ) : (
            <>
              <Swatch colour={rgb(REMOVED_COLOUR)} label={t("overlay.removed", "Removed")} />
              <Swatch colour={rgb(ADDED_COLOUR)} label={t("overlay.added", "Added")} />
              <Swatch colour="#bbb" label={t("overlay.unchanged", "Unchanged")} />
            </>
          )}
          {busy && <span className="overlay-legend__busy">{t("overlay.rendering", "Rendering...")}</span>}
        </div>
      )}
      <div className="overlay-pane__body" ref={bodyRef}>
        {hint && <p className="split-pane__hint">{hint}</p>}
        {!hint && cssHeight > 0 && (
          <div className="split-page overlay-page" style={{ width: cssWidth, height: cssHeight }}>
            <canvas ref={setCanvas} data-testid="overlay-canvas" style={{ width: cssWidth, height: cssHeight }} />
          </div>
        )}
      </div>
      {dropTarget && <SplitDropOverlay />}
    </aside>
  );
}
