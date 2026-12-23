import { type RefObject, useEffect, useState } from "react";
import { VIEWER_VIEWPORT_ATTR } from "@editor/components/viewer/usePagesPastInset";

/** Long enough to tell a click from the first half of a double click, which selects a word. */
export const CLICK_SETTLE_MS = 250;
const MAX_CLICK_TRAVEL_PX = 4;
/** Pointer this close to the viewer's bottom edge calls the bar back. */
const REVEAL_ZONE_PX = 72;

const HANDLES_OWN_CLICK =
  "a,button,input,textarea,select,[role=button],[contenteditable=true],[data-no-interaction]";
const OPEN_MENU =
  "[data-annotation-selection-menu],[data-text-selection-menu],[data-redaction-selection-menu]";
const ARMED_TOOL =
  "[data-annotation-draw-armed=true],[data-measure-tool-armed]";

/** Whether a press at `target` would do nothing but toggle the bar. */
function isIdlePress(target: Element): boolean {
  return (
    !target.closest(HANDLES_OWN_CLICK) &&
    getComputedStyle(target).cursor !== "pointer" &&
    // A press that closes a menu or drops a selection has done its job.
    !document.querySelector(OPEN_MENU) &&
    !document.querySelector(ARMED_TOOL)
  );
}

/**
 * Whether the reader's page bar is tucked away. A plain click on the pages hides
 * or shows it; scrolling, zooming and page moves (all of which scroll), and the
 * pointer nearing the bottom edge, show it.
 */
export function useReaderBarAutoHide(
  viewerRef: RefObject<HTMLElement | null>,
  enabled: boolean,
): boolean {
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    const viewer = viewerRef.current;
    if (!enabled || !viewer) return undefined;
    let press: { x: number; y: number } | null = null;
    let pending = 0;
    // Hiding from inside the zone must not be undone by the next pointer move.
    let leftZone = true;

    const cancelPending = () => window.clearTimeout(pending);
    const onPointerDown = (event: PointerEvent) => {
      cancelPending();
      const target = event.target as Element;
      const onPages = target.closest?.(`[${VIEWER_VIEWPORT_ATTR}]`);
      press =
        onPages && event.button === 0 && isIdlePress(target)
          ? { x: event.clientX, y: event.clientY }
          : null;
    };
    const onClick = (event: MouseEvent) => {
      const from = press;
      press = null;
      if (!from || event.detail > 1) return;
      const travel = Math.hypot(event.clientX - from.x, event.clientY - from.y);
      if (travel > MAX_CLICK_TRAVEL_PX) return;
      pending = window.setTimeout(() => {
        leftZone = !inZone(from.y);
        setHidden((was) => !was);
      }, CLICK_SETTLE_MS);
    };
    const onScroll = (event: Event) => {
      if (!(event.target as Element).hasAttribute?.(VIEWER_VIEWPORT_ATTR))
        return;
      cancelPending();
      setHidden(false);
    };
    const inZone = (y: number) => {
      const { bottom } = viewer.getBoundingClientRect();
      return y > bottom - REVEAL_ZONE_PX && y <= bottom;
    };
    const onPointerMove = (event: PointerEvent) => {
      if (!inZone(event.clientY)) leftZone = true;
      else if (leftZone) setHidden(false);
    };

    // Capture: the page layers stop some of these on the way up.
    viewer.addEventListener("pointerdown", onPointerDown, true);
    viewer.addEventListener("click", onClick, true);
    viewer.addEventListener("scroll", onScroll, true);
    viewer.addEventListener("pointermove", onPointerMove, true);
    return () => {
      cancelPending();
      viewer.removeEventListener("pointerdown", onPointerDown, true);
      viewer.removeEventListener("click", onClick, true);
      viewer.removeEventListener("scroll", onScroll, true);
      viewer.removeEventListener("pointermove", onPointerMove, true);
      setHidden(false);
    };
  }, [viewerRef, enabled]);

  return hidden;
}
