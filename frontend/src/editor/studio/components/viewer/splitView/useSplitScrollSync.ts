import { useCallback, useEffect, useRef, type RefObject } from "react";
import { getPageBoxes } from "@editor/services/markups/markupController";
import { isSplitPaneZoomEcho } from "@editor/services/splitView/splitViewStore";
import { anchorAt, calibrateLayout, isEcho, scrollTopFor, type PageBox } from "@editor/services/splitView/scrollAnchor";

const VIEWPORT_SELECTOR = "[data-viewer-viewport]";
const PAGE_SELECTOR = "[data-split-page-index]";
const FIND_VIEWPORT_GIVE_UP_MS = 5000;

function paneBoxes(pane: HTMLElement): PageBox[] {
  const origin = pane.getBoundingClientRect().top - pane.scrollTop;
  return [...pane.querySelectorAll<HTMLElement>(PAGE_SELECTOR)]
    .map((element) => {
      const rect = element.getBoundingClientRect();
      return { index: Number(element.dataset.splitPageIndex), top: rect.top - origin, height: rect.height };
    })
    .sort((a, b) => a.index - b.index);
}

/** The viewer's page layout in scroll pixels, calibrated against the first page it has on screen. */
function mainBoxes(viewport: HTMLElement): PageBox[] | null {
  const layout = getPageBoxes();
  const element = viewport.querySelector<HTMLElement>("[data-page-index]");
  if (!layout || !element) return null;
  const rect = element.getBoundingClientRect();
  return calibrateLayout(layout, {
    index: Number(element.dataset.pageIndex),
    top: rect.top - viewport.getBoundingClientRect().top + viewport.scrollTop,
    height: rect.height,
  });
}

interface SyncTarget {
  enabled: boolean;
  /** The element that contains the viewer; its scroll container is found inside. */
  mainRoot: HTMLElement | null;
  paneRef: RefObject<HTMLElement | null>;
}

/**
 * Keeps the viewer and the second pane at the same page and the same distance down it, whichever
 * one the reader scrolls. Returns a function that puts the viewer where the pane is, for after the pane
 * has zoomed on its own. Pages are matched by index, so it suits sheet sets and revisions, where
 * page N of one is page N of the other.
 *
 * Setting a scroll position raises a scroll event on the element that was set. The position that
 * was just written is remembered per side, and an event that lands on it is that echo, not the
 * reader, so the two sides never drive each other in a loop.
 */
export function useSplitScrollSync({ enabled, mainRoot, paneRef }: SyncTarget): () => void {
  const alignRef = useRef<() => void>(() => undefined);
  useEffect(() => {
    const pane = paneRef.current;
    if (!enabled || !mainRoot || !pane) return undefined;
    let main: HTMLElement | null = null;
    let expectedMain: number | null = null;
    let expectedPane: number | null = null;
    let stopped = false;
    let finder = 0;

    const follow = (from: "main" | "pane") => {
      if (!main) return;
      const mainLayout = mainBoxes(main);
      const paneLayout = paneBoxes(pane);
      if (!mainLayout) return;
      if (from === "main") {
        const anchor = anchorAt(mainLayout, main.scrollTop);
        const target = anchor && scrollTopFor(paneLayout, anchor);
        if (target === null || target === undefined) return;
        pane.scrollTop = target;
        expectedPane = pane.scrollTop;
      } else {
        const anchor = anchorAt(paneLayout, pane.scrollTop);
        const target = anchor && scrollTopFor(mainLayout, anchor);
        if (target === null || target === undefined) return;
        main.scrollTop = target;
        expectedMain = main.scrollTop;
      }
    };

    alignRef.current = () => follow("pane");

    const onMainScroll = () => {
      // While the pane is zooming the viewer after it, the viewer re-centres; the pane is the one in charge.
      if (isSplitPaneZoomEcho()) return;
      if (main && isEcho(main.scrollTop, expectedMain)) return;
      expectedMain = null;
      follow("main");
    };
    const onPaneScroll = () => {
      if (isEcho(pane.scrollTop, expectedPane)) return;
      expectedPane = null;
      follow("pane");
    };

    const attach = (viewport: HTMLElement) => {
      main = viewport;
      viewport.addEventListener("scroll", onMainScroll, { passive: true });
      follow("main");
    };

    const startedAt = performance.now();
    const find = () => {
      if (stopped) return;
      const viewport = mainRoot.querySelector<HTMLElement>(VIEWPORT_SELECTOR);
      if (viewport) attach(viewport);
      else if (performance.now() - startedAt < FIND_VIEWPORT_GIVE_UP_MS) finder = requestAnimationFrame(find);
    };
    find();
    pane.addEventListener("scroll", onPaneScroll, { passive: true });

    return () => {
      stopped = true;
      cancelAnimationFrame(finder);
      main?.removeEventListener("scroll", onMainScroll);
      pane.removeEventListener("scroll", onPaneScroll);
      alignRef.current = () => undefined;
    };
  }, [enabled, mainRoot, paneRef]);
  return useCallback(() => alignRef.current(), []);
}
