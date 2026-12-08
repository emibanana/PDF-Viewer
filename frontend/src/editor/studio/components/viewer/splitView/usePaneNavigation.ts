import { useEffect, useRef, type RefObject } from "react";
import { flushSync } from "react-dom";
import {
  FRAME_MS,
  MAX_PENDING_LOG,
  SETTLE_EPSILON,
  SMOOTHING_MS,
  ZOOM_PER_PIXEL,
  attachPinchGesture,
  wheelPixels,
} from "@editor/components/viewer/useViewerWheelZoom";
import { stopMomentumOnModifier } from "@editor/components/viewer/stopMomentumOnModifier";

/** Marks the page boxes of a pane; the pointer's page point is what Ctrl+wheel keeps pinned. */
export const PAN_PAGE_ATTR = "data-pan-page";

const MIDDLE_BUTTON = 1;
const LINE_HEIGHT_PX = 16;

interface Pointer {
  clientX: number;
  clientY: number;
}

interface PageAnchor {
  page: Element;
  fx: number;
  fy: number;
}

/** The page under the pointer, or the nearest one when it is over a gap or the pane's margin. */
function anchorAt(body: HTMLElement, { clientX, clientY }: Pointer): PageAnchor | null {
  let best: { page: Element; rect: DOMRect; distance: number } | null = null;
  for (const page of body.querySelectorAll(`[${PAN_PAGE_ATTR}]`)) {
    const rect = page.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;
    const distance = clientY < rect.top ? rect.top - clientY : clientY > rect.bottom ? clientY - rect.bottom : 0;
    if (!best || distance < best.distance) best = { page, rect, distance };
    if (distance === 0) break;
  }
  if (!best) return null;
  return {
    page: best.page,
    fx: (clientX - best.rect.left) / best.rect.width,
    fy: (clientY - best.rect.top) / best.rect.height,
  };
}

function pinAnchor(body: HTMLElement, anchor: PageAnchor, { clientX, clientY }: Pointer) {
  if (!anchor.page.isConnected) return;
  const rect = anchor.page.getBoundingClientRect();
  body.scrollLeft += rect.left + anchor.fx * rect.width - clientX;
  body.scrollTop += rect.top + anchor.fy * rect.height - clientY;
}

/**
 * Gives a pane that scrolls its own pages (the split view's second pane, the overlay) the viewer's
 * hands-on navigation: Ctrl/Cmd + wheel (and touchpad pinch) zooms about the pointer with the same
 * glide as the viewer, Shift + wheel scrolls sideways, and dragging with the middle button pans.
 * The viewer's own versions live in core (`useViewerWheelZoom`, `useMiddleButtonPan`) and only know
 * `data-viewer-viewport`, so a pane cannot reuse them; the glide's constants are shared so the two
 * feel alike.
 *
 * `zoomBy` must change the pane's zoom synchronously (it runs inside `flushSync`) so the pages are
 * at their new size before the pointer's page point is pinned again. Pages need `PAN_PAGE_ATTR`.
 * `onZoomed` runs after every glide step.
 */
export function usePaneNavigation(
  ref: RefObject<HTMLElement | null>,
  zoomBy: (factor: number) => void,
  onZoomed?: () => void,
): void {
  const zoomByRef = useRef(zoomBy);
  zoomByRef.current = zoomBy;
  const onZoomedRef = useRef(onZoomed);
  onZoomedRef.current = onZoomed;

  useEffect(() => {
    const body = ref.current;
    if (!body) return undefined;

    let pendingLog = 0;
    let pointer: Pointer = { clientX: 0, clientY: 0 };
    let frame = 0;
    let lastTime = 0;

    const step = (log: number) => {
      const anchor = anchorAt(body, pointer);
      const at = { ...pointer };
      flushSync(() => zoomByRef.current(Math.exp(log)));
      if (anchor) pinAnchor(body, anchor, at);
      onZoomedRef.current?.();
    };

    const tick = (time: number) => {
      frame = 0;
      if (pendingLog === 0) return;
      const dt = lastTime === 0 ? FRAME_MS : Math.min(time - lastTime, 100);
      lastTime = time;
      const settled = Math.abs(pendingLog) < SETTLE_EPSILON;
      const log = settled ? pendingLog : pendingLog * (1 - Math.exp(-dt / SMOOTHING_MS));
      pendingLog -= log;
      step(log);
      if (settled) pendingLog = 0;
      if (pendingLog !== 0) frame = requestAnimationFrame(tick);
      else lastTime = 0;
    };

    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        event.stopPropagation();
        const pixels = wheelPixels(event);
        if (pixels === 0) return;
        pointer = { clientX: event.clientX, clientY: event.clientY };
        pendingLog = Math.max(-MAX_PENDING_LOG, Math.min(MAX_PENDING_LOG, pendingLog - pixels * ZOOM_PER_PIXEL));
        if (!frame) frame = requestAnimationFrame(tick);
        return;
      }
      if (event.shiftKey && event.deltaX === 0) {
        event.preventDefault();
        const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? LINE_HEIGHT_PX : 1;
        body.scrollLeft += event.deltaY * unit;
      }
    };

    let last: Pointer | null = null;
    const onMouseMove = (event: MouseEvent) => {
      if (!last) return;
      if ((event.buttons & 4) === 0) {
        stopPan();
        return;
      }
      body.scrollLeft -= event.clientX - last.clientX;
      body.scrollTop -= event.clientY - last.clientY;
      last = { clientX: event.clientX, clientY: event.clientY };
    };
    const onMouseUp = (event: MouseEvent) => {
      if (event.button === MIDDLE_BUTTON) stopPan();
    };
    function stopPan() {
      last = null;
      document.documentElement.style.cursor = "";
      window.removeEventListener("mousemove", onMouseMove, true);
      window.removeEventListener("mouseup", onMouseUp, true);
    }
    // Cancelled on mousedown, before WebView2 starts its floating autoscroll circle.
    const onMouseDown = (event: MouseEvent) => {
      if (event.button !== MIDDLE_BUTTON) return;
      event.preventDefault();
      event.stopPropagation();
      last = { clientX: event.clientX, clientY: event.clientY };
      document.documentElement.style.cursor = "grabbing";
      window.addEventListener("mousemove", onMouseMove, true);
      window.addEventListener("mouseup", onMouseUp, true);
    };
    const cancelMiddleClick = (event: MouseEvent) => {
      if (event.button === MIDDLE_BUTTON) event.preventDefault();
    };

    body.addEventListener("wheel", onWheel, { passive: false });
    const stopMomentum = stopMomentumOnModifier();
    body.addEventListener("mousedown", onMouseDown, true);
    body.addEventListener("auxclick", cancelMiddleClick, true);
    window.addEventListener("blur", stopPan);
    const detachPinch = attachPinchGesture(body, (log, at) => {
      pointer = at;
      pendingLog = Math.max(-MAX_PENDING_LOG, Math.min(MAX_PENDING_LOG, pendingLog + log));
      if (!frame) frame = requestAnimationFrame(tick);
    });
    return () => {
      detachPinch();
      body.removeEventListener("wheel", onWheel);
      stopMomentum();
      body.removeEventListener("mousedown", onMouseDown, true);
      body.removeEventListener("auxclick", cancelMiddleClick, true);
      window.removeEventListener("blur", stopPan);
      stopPan();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [ref]);
}
