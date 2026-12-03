import { useEffect } from "react";
import { useViewportElement } from "@embedpdf/plugin-viewport/react";
import { useMarkupsUi } from "@editor/services/markups/markupsUiStore";
import { attachSinglePageView } from "@editor/services/singlePageView";
import "@editor/components/viewer/SinglePageView.css";

/** Renders inside the viewer's scroll box; applies the page bar's single-page toggle to it. */
export function SinglePageView(): null {
  const viewportRef = useViewportElement();
  const singlePage = useMarkupsUi((state) => state.singlePage);
  useEffect(() => {
    const viewport = viewportRef?.current;
    return singlePage && viewport ? attachSinglePageView(viewport) : undefined;
  }, [viewportRef, singlePage]);
  return null;
}
