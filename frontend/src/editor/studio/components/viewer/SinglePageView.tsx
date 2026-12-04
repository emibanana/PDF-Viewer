import { useEffect, useRef } from "react";
import { useDocumentState } from "@embedpdf/core/react";
import { useViewportElement } from "@embedpdf/plugin-viewport/react";
import { useZoomCapability, ZoomMode } from "@embedpdf/plugin-zoom/react";
import { useMarkupsUi } from "@editor/services/markups/markupsUiStore";
import { attachSinglePageView } from "@editor/services/singlePageView";

/**
 * Renders inside the viewer's scroll box; applies the page bar's single-page toggle to it: the
 * page is fitted whole to the window (the zoom plugin keeps it fitted as the window resizes) and
 * the wheel turns pages.
 */
export function SinglePageView({ documentId }: { documentId: string }): null {
  const viewportRef = useViewportElement();
  const { provides: zoom } = useZoomCapability();
  const singlePage = useMarkupsUi((state) => state.singlePage);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const zoomReady = zoom != null;
  const documentLoaded = useDocumentState(documentId)?.document != null;

  // Once per switch on or document load, not on every new capability object, which would undo the
  // user's own zoom. The frame wait lets the zoom plugin apply its default fit-width for a freshly
  // loaded document first, so this fit-page is the one that stays.
  useEffect(() => {
    if (!singlePage || !zoomReady || !documentLoaded) return;
    const frame = requestAnimationFrame(() => zoomRef.current?.requestZoom(ZoomMode.FitPage));
    return () => cancelAnimationFrame(frame);
  }, [singlePage, zoomReady, documentLoaded]);

  useEffect(() => {
    const viewport = viewportRef?.current;
    return singlePage && viewport ? attachSinglePageView(viewport) : undefined;
  }, [viewportRef, singlePage]);
  return null;
}
