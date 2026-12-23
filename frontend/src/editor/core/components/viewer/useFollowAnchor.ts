import { useEffect, useState, type RefObject } from "react";
import { VIEWER_VIEWPORT_ATTR } from "@editor/components/viewer/usePagesPastInset";

export interface FloatingMenuPosition {
  top: number;
  /** Horizontal centre of the menu; render it with `translateX(-50%)`. */
  left: number;
  /** True when the menu sits above the anchor (render with `translateY(-100%)`). */
  above: boolean;
}

const GAP = 8;
const EDGE = 8;

/** Places a fixed menu under (or above) the anchor's box, flipped and clamped to stay inside the window. */
export function placeFloatingMenu(
  anchor: { top: number; bottom: number; left: number; width: number },
  menu: { width: number; height: number },
  viewport: { width: number; height: number },
  preferAbove: boolean,
): FloatingMenuPosition {
  const fitsBelow = anchor.bottom + GAP + menu.height <= viewport.height - EDGE;
  const fitsAbove = anchor.top - GAP - menu.height >= EDGE;
  const above = preferAbove ? fitsAbove || !fitsBelow : !fitsBelow && fitsAbove;
  const half = menu.width / 2;
  const centre = anchor.left + anchor.width / 2;
  const minLeft = EDGE + half;
  const maxLeft = viewport.width - EDGE - half;
  const left =
    minLeft > maxLeft
      ? viewport.width / 2
      : Math.min(Math.max(centre, minLeft), maxLeft);
  const rawTop = above ? anchor.top - GAP : anchor.bottom + GAP;
  const top = above
    ? Math.max(rawTop, EDGE + menu.height)
    : Math.min(rawTop, Math.max(EDGE, viewport.height - EDGE - menu.height));
  return { top: Math.round(top), left: Math.round(left), above };
}

/**
 * Keeps a fixed menu attached to an element that moves with the page.
 *
 * Polls once per animation frame while active rather than listening for scroll and resize:
 * the pages box also moves when a side panel, dock or split pane opens, or when fit-width zoom
 * re-flows, and none of those fire an event on the window, so a listener-only menu stays where the
 * markup was. One `getBoundingClientRect` per frame for the one selected item is cheap, and state
 * changes only when the position does.
 */
export function useFollowAnchor(
  anchorRef: RefObject<HTMLElement | null>,
  menuRef: RefObject<HTMLElement | null>,
  active: boolean,
  preferAbove = false,
): FloatingMenuPosition | null {
  const [position, setPosition] = useState<FloatingMenuPosition | null>(null);

  useEffect(() => {
    if (!active) {
      setPosition(null);
      return;
    }
    let frame = 0;
    let last = "";
    const tick = () => {
      frame = requestAnimationFrame(tick);
      const anchor = anchorRef.current;
      if (!anchor || !anchor.isConnected) return;
      const a = anchor.getBoundingClientRect();
      const m = menuRef.current?.getBoundingClientRect();
      const next = placeFloatingMenu(
        a,
        { width: m?.width ?? 0, height: m?.height ?? 0 },
        {
          width: window.innerWidth,
          // A dock under the pages is not room for the menu.
          height: Math.min(
            window.innerHeight,
            anchor.closest(`[${VIEWER_VIEWPORT_ATTR}]`)?.getBoundingClientRect()
              .bottom ?? Infinity,
          ),
        },
        preferAbove,
      );
      const key = `${next.top},${next.left},${next.above}`;
      if (key === last) return;
      last = key;
      setPosition(next);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [active, anchorRef, menuRef, preferAbove]);

  return position;
}
