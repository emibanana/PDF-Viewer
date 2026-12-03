import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { setOverlayFile, setOverlayReadout, useOverlay, zoomOverlayBy } from "@editor/services/overlay/overlayStore";
import { useMarkupDockLayout } from "@editor/components/viewer/markups/useMarkupDockLayout";
import { SplitDropOverlay } from "@editor/components/viewer/splitView/SplitDropOverlay";
import { PAN_PAGE_ATTR, usePaneNavigation } from "@editor/components/viewer/splitView/usePaneNavigation";
import { usePaneFileDrop } from "@editor/components/viewer/splitView/usePaneFileDrop";
import { useOverlayDocuments, usePdfDocument } from "@editor/components/viewer/overlay/useOverlayDocuments";
import { framePixels, pageSizeOf, type PageSpec } from "@editor/components/viewer/overlay/renderLayers";
import { useOverlayRender, type PagePair } from "@editor/components/viewer/overlay/useOverlayRender";
import "@editor/components/viewer/splitView/SplitViewPane.css";
import "@editor/components/viewer/overlay/OverlayPane.css";

/** Matches `.overlay-pane__body`'s padding, so a page at fit width does not need a horizontal scrollbar. */
const BODY_INSET_PX = 24;
const WIDTH_STEP = 16;

interface PageSize {
  width: number;
  height: number;
}

/** The page asked for, or null past the file's last page (that side is then bare paper). */
function usePageSpec(pdf: PageSpec["pdf"] | null, page: number, rotation: number): PageSpec | null {
  return useMemo(() => (pdf && page >= 1 && page <= pdf.numPages ? { pdf, page, rotation } : null), [pdf, page, rotation]);
}

/**
 * The overlay compare: one page of each of two open documents composited on one canvas, filling
 * the viewer's whole area. The bar picks the files, pages them (together while linked), turns
 * each, and sets the colours and the nudge. Each page is scaled to fit the frame of file 1's page,
 * so an A3 sheet over an A4 one lands on the same area. A PDF dropped here becomes file 2.
 * Read-only: it draws the files as saved, without the viewer's unsaved edits.
 */
export function OverlayPane() {
  const { t } = useTranslation();
  const overlay = useOverlay();
  const { choices, a, b } = useOverlayDocuments();
  const { bottomPx } = useMarkupDockLayout();
  const docA = usePdfDocument(a?.file ?? null);
  const docB = usePdfDocument(b?.file ?? null);
  const { dropTarget, handlers: dropHandlers } = usePaneFileDrop(choices, (id) => setOverlayFile("b", id));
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

  usePaneNavigation(bodyRef, zoomOverlayBy);

  const specA = usePageSpec(docA.pdf, overlay.pageA, a ? (overlay.rotations[a.id] ?? 0) : 0);
  const specB = usePageSpec(docB.pdf, overlay.pageB, b ? (overlay.rotations[b.id] ?? 0) : 0);
  const pair = useMemo<PagePair | null>(
    () => (docA.pdf && (docB.pdf || !b) ? { a: specA, b: specB } : null),
    [docA.pdf, docB.pdf, b, specA, specB],
  );

  // The frame follows file 1's page; past its last page, file 2's.
  const framing = specA ?? specB;
  useEffect(() => {
    setPageSize(null);
    if (!framing) return undefined;
    let cancelled = false;
    void pageSizeOf(framing)
      .then((size) => !cancelled && setPageSize(size))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [framing]);

  const cssWidth = Math.round(fitWidth * overlay.zoom);
  const cssHeight = pageSize ? Math.round((cssWidth * pageSize.height) / pageSize.width) : 0;
  const pixels = framePixels(cssWidth, cssHeight, window.devicePixelRatio || 1);
  const { busy, failed } = useOverlayRender(canvas, pageSize ? pair : null, pixels.width, pixels.height, overlay);

  useEffect(() => {
    setOverlayReadout({
      percent: pageSize ? Math.round((cssWidth / pageSize.width) * 100) : 100,
      pageCountA: docA.pdf?.numPages ?? 0,
      pageCountB: docB.pdf?.numPages ?? 0,
    });
  }, [cssWidth, pageSize, docA.pdf, docB.pdf]);

  const hint = !b
    ? t("overlay.needSecond", "Open a second PDF to compare the two.")
    : docA.error || docB.error || failed
      ? t("overlay.failed", "These pages could not be shown.")
      : null;

  return (
    <aside
      className="split-pane overlay-pane"
      style={{ bottom: bottomPx }}
      data-testid="overlay-pane"
      aria-label={t("overlay.title", "Overlay pages")}
      {...dropHandlers}
    >
      <div className="overlay-pane__body" ref={bodyRef}>
        {hint && <p className="split-pane__hint">{hint}</p>}
        {!hint && cssHeight > 0 && (
          <div className="split-page overlay-page" {...{ [PAN_PAGE_ATTR]: "" }} style={{ width: cssWidth, height: cssHeight }}>
            <canvas ref={setCanvas} data-testid="overlay-canvas" style={{ width: cssWidth, height: cssHeight }} />
          </div>
        )}
        {busy && <span className="overlay-pane__busy">{t("overlay.rendering", "Rendering...")}</span>}
      </div>
      {dropTarget && <SplitDropOverlay />}
    </aside>
  );
}
