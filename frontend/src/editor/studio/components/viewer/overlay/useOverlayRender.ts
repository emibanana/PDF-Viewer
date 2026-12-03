import { useEffect, useRef, useState } from "react";
import { compositeOverlay, parseHexColour } from "@editor/services/overlay/overlayComposite";
import type { OverlayState } from "@editor/services/overlay/overlayStore";
import {
  flattenFitted,
  pageSizeOf,
  paperCanvas,
  releaseCanvas,
  renderFitted,
  type Layer,
  type PageSpec,
} from "@editor/components/viewer/overlay/renderLayers";

const PT_PER_MM = 72 / 25.4;

/** The two pages to lay over each other; null is a side with no page there, drawn as bare paper. */
export interface PagePair {
  a: PageSpec | null;
  b: PageSpec | null;
}

interface Rendered {
  /** The inputs it was drawn from, to tell a stale bitmap from a current one. */
  source: PagePair;
  width: number;
  height: number;
  /** Bitmap pixels per PDF point of file 1's page, which sets the frame. */
  pxPerPt: number;
  a: ImageData;
  /** File 2's page as its own canvas, so the nudge moves it without a re-render. */
  b: Layer | null;
}

type CompositeSettings = Pick<OverlayState, "mode" | "oldColour" | "newColour" | "offsetXmm" | "offsetYmm" | "balance">;

/**
 * Draws the overlay of `pair` into `canvas`, `width` by `height` bitmap pixels. Both pages are
 * rendered once per pair and size; colours, mode, balance and nudge only recomposite. Rendering is
 * cancelled when its inputs change, and every scratch canvas is released.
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

  const { a, b } = pair ?? {};
  useEffect(() => {
    setFailed(false);
    if (!pair || (!a && !b) || width < 1 || height < 1) return undefined;
    let cancelled = false;
    const cancels: (() => void)[] = [];
    const track = (cancel: () => void) => cancels.push(cancel);
    void (async () => {
      let layerB: Layer | null = null;
      try {
        const pixelsA = await flattenFitted(a ?? null, width, height, track);
        layerB = b ? await renderFitted(b, width, height, track) : null;
        if (cancelled) return;
        const sizeA = a ? await pageSizeOf(a) : null;
        if (cancelled) return;
        const pxPerPt = sizeA ? Math.min(width / sizeA.width, height / sizeA.height) : (layerB?.scale ?? 1);
        const next: Rendered = {
          source: pair,
          width,
          height,
          pxPerPt,
          a: pixelsA,
          b: layerB,
        };
        if (renderedRef.current?.b) releaseCanvas(renderedRef.current.b.canvas);
        renderedRef.current = next;
        layerB = null;
        setRendered(next);
      } catch {
        if (!cancelled) setFailed(true);
      } finally {
        if (layerB) releaseCanvas(layerB.canvas);
      }
    })();
    return () => {
      cancelled = true;
      cancels.forEach((cancel) => cancel());
    };
  }, [pair, a, b, width, height]);

  useEffect(
    () => () => {
      if (renderedRef.current?.b) releaseCanvas(renderedRef.current.b.canvas);
      renderedRef.current = null;
    },
    [],
  );

  const { mode, oldColour, newColour, offsetXmm, offsetYmm, balance } = settings;
  useEffect(() => {
    if (!canvas || !rendered) return undefined;
    const frame = requestAnimationFrame(() => {
      const { width: w, height: h, pxPerPt, b: layer } = rendered;
      const paper = paperCanvas(w, h);
      const shift = PT_PER_MM * pxPerPt;
      if (layer) paper.drawImage(layer.canvas, layer.x + offsetXmm * shift, layer.y + offsetYmm * shift);
      const pixelsB = paper.getImageData(0, 0, w, h).data;
      releaseCanvas(paper.canvas);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      const context = canvas.getContext("2d");
      if (!context) return;
      const out = context.createImageData(w, h);
      compositeOverlay(rendered.a.data, pixelsB, out.data, {
        mode,
        oldColour: parseHexColour(oldColour),
        newColour: parseHexColour(newColour),
        oldWeight: Math.min(1, 2 * (1 - balance)),
        newWeight: Math.min(1, 2 * balance),
      });
      context.putImageData(out, 0, 0);
    });
    return () => cancelAnimationFrame(frame);
  }, [canvas, rendered, mode, oldColour, newColour, offsetXmm, offsetYmm, balance]);

  const stale = !rendered || rendered.source !== pair || rendered.width !== width || rendered.height !== height;
  return { busy: !!pair && stale && !failed, failed };
}
