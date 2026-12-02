import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { compositeOverlay, parseHexColour } from "@editor/services/overlay/overlayComposite";
import type { OverlayState } from "@editor/services/overlay/overlayStore";

/**
 * Cap on the composite's pixels. The per-pixel pass runs on the main thread and takes about
 * 10 ms per million pixels; past this a slider drag stutters, and the bitmap is upscaled instead.
 */
const MAX_PIXELS = 6_000_000;
const PT_PER_MM = 72 / 25.4;

export interface PagePair {
  current: PDFDocumentProxy;
  currentPage: number;
  other: PDFDocumentProxy;
  otherPage: number;
}

/** A page drawn to fit inside the frame, centred. */
interface Layer {
  canvas: HTMLCanvasElement;
  x: number;
  y: number;
}

interface Rendered {
  /** The inputs it was drawn from, to tell a stale bitmap from a current one. */
  source: PagePair;
  width: number;
  height: number;
  /** Bitmap pixels per PDF point of the viewer's page. */
  pxPerPt: number;
  current: ImageData;
  other: Layer;
}

function releaseCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 0;
  canvas.height = 0;
}

async function renderFitted(
  pdf: PDFDocumentProxy,
  pageNumber: number,
  frameWidth: number,
  frameHeight: number,
  track: (cancel: () => void) => void,
): Promise<Layer & { scale: number }> {
  const page = await pdf.getPage(pageNumber);
  const natural = page.getViewport({ scale: 1 });
  const scale = Math.min(frameWidth / natural.width, frameHeight / natural.height);
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("No 2D context");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  const task = page.render({ canvasContext: context, viewport, canvas });
  track(() => task.cancel());
  try {
    await task.promise;
  } finally {
    page.cleanup();
  }
  return { canvas, x: (frameWidth - canvas.width) / 2, y: (frameHeight - canvas.height) / 2, scale };
}

function paperCanvas(width: number, height: number): CanvasRenderingContext2D {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("No 2D context");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, width, height);
  return context;
}

/** The bitmap size for a frame drawn `cssWidth` by `cssHeight`, at device resolution up to {@link MAX_PIXELS}. */
export function framePixels(cssWidth: number, cssHeight: number, ratio: number): { width: number; height: number } {
  let width = cssWidth * ratio;
  let height = cssHeight * ratio;
  const over = (width * height) / MAX_PIXELS;
  if (over > 1) {
    width /= Math.sqrt(over);
    height /= Math.sqrt(over);
  }
  return { width: Math.max(1, Math.floor(width)), height: Math.max(1, Math.floor(height)) };
}

type CompositeSettings = Pick<
  OverlayState,
  "mode" | "swapped" | "oldColour" | "newColour" | "offsetXmm" | "offsetYmm" | "balance"
>;

/**
 * Draws the overlay of `pair` into `canvas`, `width` by `height` bitmap pixels. Both pages
 * are rendered once per pair and size; colours, mode, balance and nudge only recomposite.
 * Rendering is cancelled when its inputs change, and every scratch canvas is released.
 */
export function useOverlayRender(
  canvas: HTMLCanvasElement | null,
  pair: PagePair | null,
  width: number,
  height: number,
  settings: CompositeSettings,
): { busy: boolean; failed: boolean } {
  const [rendered, setRendered] = useState<Rendered | null>(null);
  const [failed, setFailed] = useState(false);
  const renderedRef = useRef<Rendered | null>(null);

  const { current, currentPage, other, otherPage } = pair ?? {};
  useEffect(() => {
    setFailed(false);
    if (!current || !other || !currentPage || !otherPage || width < 1 || height < 1) return undefined;
    let cancelled = false;
    const cancels: (() => void)[] = [];
    const track = (cancel: () => void) => cancels.push(cancel);
    void (async () => {
      let currentLayer: (Layer & { scale: number }) | null = null;
      try {
        currentLayer = await renderFitted(current, currentPage, width, height, track);
        const otherLayer = await renderFitted(other, otherPage, width, height, track);
        if (cancelled) {
          releaseCanvas(otherLayer.canvas);
          return;
        }
        const paper = paperCanvas(width, height);
        paper.drawImage(currentLayer.canvas, currentLayer.x, currentLayer.y);
        const next: Rendered = {
          source: { current, currentPage, other, otherPage },
          width,
          height,
          pxPerPt: currentLayer.scale,
          current: paper.getImageData(0, 0, width, height),
          other: otherLayer,
        };
        releaseCanvas(paper.canvas);
        if (renderedRef.current) releaseCanvas(renderedRef.current.other.canvas);
        renderedRef.current = next;
        setRendered(next);
      } catch {
        if (!cancelled) setFailed(true);
      } finally {
        if (currentLayer) releaseCanvas(currentLayer.canvas);
      }
    })();
    return () => {
      cancelled = true;
      cancels.forEach((cancel) => cancel());
    };
  }, [current, currentPage, other, otherPage, width, height]);

  useEffect(
    () => () => {
      if (renderedRef.current) releaseCanvas(renderedRef.current.other.canvas);
      renderedRef.current = null;
    },
    [],
  );

  const { mode, swapped, oldColour, newColour, offsetXmm, offsetYmm, balance } = settings;
  useEffect(() => {
    if (!canvas || !rendered) return undefined;
    const frame = requestAnimationFrame(() => {
      const { width: w, height: h, pxPerPt, other: layer } = rendered;
      const paper = paperCanvas(w, h);
      const shift = PT_PER_MM * pxPerPt;
      paper.drawImage(layer.canvas, layer.x + offsetXmm * shift, layer.y + offsetYmm * shift);
      const otherPixels = paper.getImageData(0, 0, w, h).data;
      releaseCanvas(paper.canvas);
      const currentPixels = rendered.current.data;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      const context = canvas.getContext("2d");
      if (!context) return;
      const out = context.createImageData(w, h);
      compositeOverlay(swapped ? currentPixels : otherPixels, swapped ? otherPixels : currentPixels, out.data, {
        mode,
        oldColour: parseHexColour(oldColour),
        newColour: parseHexColour(newColour),
        oldWeight: Math.min(1, 2 * (1 - balance)),
        newWeight: Math.min(1, 2 * balance),
      });
      context.putImageData(out, 0, 0);
    });
    return () => cancelAnimationFrame(frame);
  }, [canvas, rendered, mode, swapped, oldColour, newColour, offsetXmm, offsetYmm, balance]);

  const stale =
    !rendered ||
    rendered.source.current !== current ||
    rendered.source.other !== other ||
    rendered.source.currentPage !== currentPage ||
    rendered.source.otherPage !== otherPage ||
    rendered.width !== width ||
    rendered.height !== height;
  return { busy: !!pair && stale && !failed, failed };
}
