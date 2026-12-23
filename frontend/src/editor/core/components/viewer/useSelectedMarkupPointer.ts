import { useEffect } from "react";
import { VIEWER_VIEWPORT_ATTR } from "@editor/components/viewer/usePagesPastInset";

const MARKUP = "[data-no-interaction]";
/** The elements the renderers put under a markup to be pointed at; they carry the cursor. */
const HIT_AREA = 'svg [style*="cursor: move"], svg [style*="cursor: pointer"]';
/** Read by selectionHandleUI.css for the cursor. */
const PRESS_ATTR = "data-markup-press";

interface PressTarget {
  element: Element;
  kind: "move" | "select";
}

const markupOf = (element: Element) => element.closest<HTMLElement>(MARKUP);
const isHitArea = (element: Element) => element.matches(HIT_AREA);

function isPainted(fill: string): boolean {
  return fill !== "none" && fill !== "transparent" && !/, 0\)$/.test(fill);
}

/** Whether (x, y) is on something the markup draws, rather than inside an outline with no fill. */
function isOnInk(hit: Element, x: number, y: number): boolean {
  if (!(hit instanceof SVGGeometryElement)) return true;
  const matrix = hit.getScreenCTM();
  if (!matrix) return true;
  const point = new DOMPoint(x, y).matrixTransform(matrix.inverse());
  if (hit.isPointInStroke(point)) return true;
  const shapes = hit.ownerSVGElement?.querySelectorAll("path, rect, ellipse");
  return [...(shapes ?? [])].some((shape) =>
    isPainted(getComputedStyle(shape).fill),
  );
}

/**
 * What a press at (x, y) acts on when the browser's own pick would be wrong, or null to leave it.
 * The selected markup wins over the ones drawn above it, except inside an unfilled outline,
 * where a markup it surrounds can still be picked.
 */
function pressTarget(event: PointerEvent): PressTarget | null {
  const target = event.target;
  if (!(target instanceof Element) || event.ctrlKey || event.metaKey)
    return null;
  const layer = target.closest("[data-annotation-layer]");
  // Only a markup that is selected on its own has handles in its container.
  const selected =
    layer?.querySelector(`${MARKUP} .markup-node`)?.closest(MARKUP) ?? null;
  const [visual, interaction] = selected?.children ?? [];
  const box = interaction?.lastElementChild;
  if (!box || interaction.contains(target)) return null;
  if (markupOf(target) === null) return null;

  const { clientX: x, clientY: y } = event;
  const under = document
    .elementsFromPoint(x, y)
    .filter((el) => layer?.contains(el) && markupOf(el));
  const own = under.find((el) => visual.contains(el) && isHitArea(el));
  if (!own) return null;
  const other = under.find((el) => markupOf(el) !== selected);
  if (!other || isOnInk(own, x, y)) return { element: box, kind: "move" };
  return { element: other, kind: "select" };
}

/**
 * Moves a selected markup by its own line or area. The plugin moves it by its bounding box,
 * which selectionHandleUI.css switches off for drawn shapes: presses on the shape are handed to
 * that box here, and the selected shape is picked ahead of its neighbours.
 */
export function useSelectedMarkupPointer(): void {
  useEffect(() => {
    let marked: Element | null = null;
    const mark = (element: Element | null, kind?: PressTarget["kind"]) => {
      if (marked !== element) marked?.removeAttribute(PRESS_ATTR);
      marked = element;
      if (kind) element?.setAttribute(PRESS_ATTR, kind);
    };
    const inViewer = (event: PointerEvent) =>
      event.target instanceof Element &&
      event.target.closest(`[${VIEWER_VIEWPORT_ATTR}]`) !== null;

    const onMove = (event: PointerEvent) => {
      if (event.buttons !== 0) return;
      const press = inViewer(event) ? pressTarget(event) : null;
      if (press) mark(event.target as Element, press.kind);
      else mark(null);
    };
    const onDown = (event: PointerEvent) => {
      if (event.button !== 0 || !event.isTrusted || !inViewer(event)) return;
      const press = pressTarget(event);
      if (!press || press.element === event.target) return;
      event.stopImmediatePropagation();
      if (!press.element.dispatchEvent(new PointerEvent(event.type, event)))
        event.preventDefault();
    };
    window.addEventListener("pointermove", onMove, {
      capture: true,
      passive: true,
    });
    window.addEventListener("pointerdown", onDown, true);
    return () => {
      mark(null);
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("pointerdown", onDown, true);
    };
  }, []);
}
