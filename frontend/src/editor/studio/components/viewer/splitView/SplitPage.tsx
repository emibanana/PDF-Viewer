import { memo, useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { PAN_PAGE_ATTR } from "@editor/components/viewer/splitView/usePaneNavigation";
import { drawDifference, framePixels } from "@editor/components/viewer/overlay/renderLayers";

interface SplitPageProps {
  pdf: PDFDocumentProxy;
  index: number;
  /** The page at scale 1, before any rotation the pane adds. */
  size: { width: number; height: number };
  /** Width the page is drawn at, in CSS pixels. */
  cssWidth: number;
  /** Rotation added to the page's own, in degrees. */
  rotation: number;
  /** The viewer's document: when set, the page shows what differs from the same page of it. */
  against?: PDFDocumentProxy | null;
}

/**
 * One page of the second pane. Its box has the page's final size from the start so scroll
 * positions are right before anything is drawn; the bitmap is drawn when the page nears the
 * viewport and dropped when it leaves, which keeps a long set of sheets from holding every page.
 */
export const SplitPage = memo(function SplitPage({ pdf, index, size, cssWidth, rotation, against }: SplitPageProps) {
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [near, setNear] = useState(false);
  const turned = rotation % 180 !== 0;
  const naturalWidth = turned ? size.height : size.width;
  const naturalHeight = turned ? size.width : size.height;
  const cssHeight = Math.round((cssWidth * naturalHeight) / naturalWidth);

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return undefined;
    const root = box.closest("[data-split-viewport]");
    const observer = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), {
      root: root instanceof Element ? root : null,
      rootMargin: "600px 0px",
    });
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    if (!near) {
      canvas.width = 0;
      canvas.height = 0;
      return undefined;
    }
    let cancelled = false;
    let task: { cancel: () => void; promise: Promise<unknown> } | null = null;
    const cancels: (() => void)[] = [];
    if (against) {
      const { width, height } = framePixels(cssWidth, cssHeight, window.devicePixelRatio || 1);
      canvas.width = width;
      canvas.height = height;
      const hasCounterpart = index + 1 <= against.numPages;
      void drawDifference(
        canvas,
        hasCounterpart ? { pdf: against, page: index + 1, rotation: 0 } : null,
        { pdf, page: index + 1, rotation },
        (cancel) => cancels.push(cancel),
      ).catch(() => undefined);
      return () => {
        cancelled = true;
        cancels.forEach((cancel) => cancel());
      };
    }
    void (async () => {
      try {
        const page = await pdf.getPage(index + 1);
        if (cancelled) return;
        const ratio = window.devicePixelRatio || 1;
        const viewport = page.getViewport({
          scale: (cssWidth / naturalWidth) * ratio,
          rotation: (page.rotate + rotation) % 360,
        });
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        const context = canvas.getContext("2d");
        if (!context) return;
        task = page.render({ canvasContext: context, viewport, canvas });
        await task.promise;
        page.cleanup();
      } catch {
        // A cancelled render rejects; a page that fails to draw stays blank.
      }
    })();
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [near, pdf, index, naturalWidth, cssWidth, cssHeight, rotation, against]);

  return (
    <div
      ref={boxRef}
      className="split-page"
      data-split-page-index={index}
      {...{ [PAN_PAGE_ATTR]: "" }}
      style={{ width: cssWidth, height: cssHeight }}
    >
      <canvas ref={canvasRef} style={{ width: cssWidth, height: cssHeight }} />
    </div>
  );
});
