import { useEffect, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { useDocumentState } from "@embedpdf/core/react";

/** How long the zoom must hold still before an overlay is laid out at the new scale. */
export const ZOOM_SETTLE_MS = 150;

/** `scale`, but only after it has held still for `delayMs`. */
export function useSettledScale(
  scale: number,
  delayMs: number = ZOOM_SETTLE_MS,
): number {
  return useSettlingScale(scale, delayMs)[0];
}

/** As `useSettledScale`, plus a call that settles at once, re-rendered by the time it returns. */
export function useSettlingScale(
  scale: number,
  delayMs: number = ZOOM_SETTLE_MS,
): [settled: number, settleNow: () => void] {
  const [settled, setSettled] = useState(scale);
  useEffect(() => {
    if (scale === settled) return undefined;
    const timer = window.setTimeout(() => setSettled(scale), delayMs);
    return () => window.clearTimeout(timer);
  }, [scale, settled, delayMs]);
  const settleNow = () => {
    if (scale !== settled) flushSync(() => setSettled(scale));
  };
  return [settled, settleNow];
}

/**
 * Lays an overlay out at the last settled zoom and stretches it with a transform while a zoom is
 * under way. `children` gets the scale to lay out at.
 *
 * A marked-up page holds thousands of positioned nodes; laying them out again at every frame of a
 * zoom glide was most of each frame. Under a transform the browser only repaints them, and they
 * are laid out once, when the zoom stops. Vector content stays sharp because the layer is not
 * promoted to its own composited bitmap (no `will-change`).
 *
 * The wrapper fills the page box at the current zoom and passes pointer events through; the
 * overlay's own elements set theirs.
 */
export function ZoomSettledLayer({
  documentId,
  children,
  ...attributes
}: {
  documentId: string;
  children: (scale: number) => ReactNode;
} & Record<`data-${string}`, string>) {
  const scale = useDocumentState(documentId)?.scale ?? 1;
  const settled = useSettledScale(scale);
  const ratio = scale / settled;
  return (
    <div
      {...attributes}
      data-zooming={ratio === 1 ? undefined : ""}
      style={{
        position: "absolute",
        left: 0,
        top: 0,
        width: `${100 / ratio}%`,
        height: `${100 / ratio}%`,
        transform: ratio === 1 ? undefined : `scale(${ratio})`,
        transformOrigin: "0 0",
        pointerEvents: "none",
      }}
    >
      {children(settled)}
    </div>
  );
}
