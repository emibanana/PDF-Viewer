import { useEffect } from "react";
import { VIEWER_VIEWPORT_ATTR } from "@editor/components/viewer/usePagesPastInset";

const MIDDLE_BUTTON = 1;

/**
 * Dragging with the middle mouse button pans the page view, and the browser's own middle-click
 * autoscroll (the floating circle that drifts the view) never starts: `mousedown` is cancelled
 * in the capture phase, before WebView2 enters that mode.
 *
 * Scrolls the `data-viewer-viewport` element directly, the one scroller the zoom code
 * expects (see docs/developer/VIEWER-ZOOM.md).
 *
 * The pointer events of a middle-button press are kept from the page layers for its whole
 * lifetime, so no armed tool (a measurement, a shape, a text selection) starts or extends
 * anything while the user pans.
 */
export function useMiddleButtonPan(): void {
  useEffect(() => {
    let viewport: HTMLElement | null = null;
    let last = { x: 0, y: 0 };
    let swallowingPointer = false;

    const onMouseDown = (event: MouseEvent) => {
      if (event.button !== MIDDLE_BUTTON) return;
      const target = event.target instanceof Element ? event.target : null;
      const inside =
        target?.closest<HTMLElement>(`[${VIEWER_VIEWPORT_ATTR}]`) ?? null;
      if (!inside) return;
      event.preventDefault();
      event.stopPropagation();
      viewport = inside;
      last = { x: event.clientX, y: event.clientY };
      document.documentElement.style.cursor = "grabbing";
    };

    const onMouseMove = (event: MouseEvent) => {
      if (!viewport) return;
      if ((event.buttons & 4) === 0) {
        stop();
        return;
      }
      viewport.scrollLeft -= event.clientX - last.x;
      viewport.scrollTop -= event.clientY - last.y;
      last = { x: event.clientX, y: event.clientY };
    };

    function stop() {
      viewport = null;
      swallowingPointer = false;
      document.documentElement.style.cursor = "";
    }

    // stopPropagation only: cancelling pointerdown would also suppress the mousedown that starts the pan.
    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== MIDDLE_BUTTON) return;
      const target = event.target instanceof Element ? event.target : null;
      if (!target?.closest(`[${VIEWER_VIEWPORT_ATTR}]`)) return;
      swallowingPointer = true;
      event.stopPropagation();
    };

    const onPointerMoveOrUp = (event: PointerEvent) => {
      if (!swallowingPointer) return;
      event.stopPropagation();
      if (event.type === "pointerup" || event.type === "pointercancel")
        swallowingPointer = false;
    };

    const onMouseUp = (event: MouseEvent) => {
      if (event.button === MIDDLE_BUTTON) stop();
    };

    const cancelMiddleClick = (event: MouseEvent) => {
      if (event.button !== MIDDLE_BUTTON) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest(`[${VIEWER_VIEWPORT_ATTR}]`)) event.preventDefault();
    };

    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("pointermove", onPointerMoveOrUp, true);
    window.addEventListener("pointerup", onPointerMoveOrUp, true);
    window.addEventListener("pointercancel", onPointerMoveOrUp, true);
    window.addEventListener("mousedown", onMouseDown, true);
    window.addEventListener("auxclick", cancelMiddleClick, true);
    window.addEventListener("mousemove", onMouseMove, true);
    window.addEventListener("mouseup", onMouseUp, true);
    window.addEventListener("blur", stop);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("pointermove", onPointerMoveOrUp, true);
      window.removeEventListener("pointerup", onPointerMoveOrUp, true);
      window.removeEventListener("pointercancel", onPointerMoveOrUp, true);
      window.removeEventListener("mousedown", onMouseDown, true);
      window.removeEventListener("auxclick", cancelMiddleClick, true);
      window.removeEventListener("mousemove", onMouseMove, true);
      window.removeEventListener("mouseup", onMouseUp, true);
      window.removeEventListener("blur", stop);
      stop();
    };
  }, []);
}
