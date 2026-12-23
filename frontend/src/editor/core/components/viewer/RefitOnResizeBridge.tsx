import { useEffect, useRef } from "react";
import { flushSync } from "react-dom";
import { ZoomMode } from "@embedpdf/plugin-zoom/react";
import { useViewportCapability } from "@embedpdf/plugin-viewport/react";
import { useViewer } from "@editor/contexts/ViewerContext";
import { useActiveDocumentId } from "@editor/components/viewer/useActiveDocumentId";
import { VIEWER_VIEWPORT_ATTR } from "@editor/components/viewer/usePagesPastInset";
import { shouldRefitOnResize } from "@editor/components/viewer/refitOnResize";

const mountedPages = (viewport: Element) => [
  ...viewport.querySelectorAll<HTMLElement>("[data-page-index]"),
];

/** Keeps whatever part of the document is at the viewport's top edge there; call the result after the pages change size. */
function holdTopEdge(viewport: HTMLElement): () => void {
  const top = viewport.getBoundingClientRect().top;
  const page = mountedPages(viewport).find(
    (el) => el.getBoundingClientRect().bottom > top,
  );
  if (!page) return () => {};
  const rect = page.getBoundingClientRect();
  const fraction = (top - rect.top) / rect.height;
  return () => {
    if (!page.isConnected) return;
    const now = page.getBoundingClientRect();
    viewport.scrollTop +=
      now.top + fraction * now.height - viewport.getBoundingClientRect().top;
  };
}

/**
 * Refits the pages in the same frame as the viewport's width changes, so a side
 * panel sliding open and the page shrinking beside it read as one movement. The
 * zoom plugin's own refit waits 150 ms and lands as a second jump.
 */
export function RefitOnResizeBridge() {
  const documentId = useActiveDocumentId();
  const { provides: viewports } = useViewportCapability();
  // The context's functions change identity on every render.
  const viewer = useViewer();
  const viewerRef = useRef(viewer);
  viewerRef.current = viewer;

  useEffect(() => {
    if (!viewports || !documentId) return undefined;
    // The outer width: a refit can add or remove the scrollbar, and answering
    // that change of the inner width would never settle.
    let width = 0;
    return viewports.onViewportResize((event) => {
      if (event.documentId !== documentId) return;
      const before = width;
      width = event.metrics.width;
      if (before === 0 || width === 0 || before === width) return;
      const viewport = document.querySelector<HTMLElement>(
        `[${VIEWER_VIEWPORT_ATTR}]`,
      );
      if (!viewport) return;
      const { zoomActions, getZoomState } = viewerRef.current;
      const { level } = getZoomState();
      const refit = shouldRefitOnResize({
        fitting: level === ZoomMode.FitWidth || level === ZoomMode.Automatic,
        before,
        after: width,
        widestPage: Math.max(
          0,
          ...mountedPages(viewport).map(
            (el) => el.getBoundingClientRect().width,
          ),
        ),
      });
      if (!refit) return;
      const holdPosition = holdTopEdge(viewport);
      flushSync(() => zoomActions.requestZoom(ZoomMode.FitWidth));
      holdPosition();
      // The plugin applies its own scroll on the next frame.
      requestAnimationFrame(holdPosition);
    });
  }, [viewports, documentId]);

  return null;
}
