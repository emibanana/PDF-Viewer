/** Set on the viewer's scroll box while it shows one page at a time. */
export const SINGLE_PAGE_ATTR = "data-single-page";
/** Set on the page in view; the stylesheet hides every other page while the box is in single-page mode. */
export const CURRENT_PAGE_ATTR = "data-current-page";

const PAGE = "[data-page-index]";
/** A trackpad's inertia fires wheel events for a second or more; one page turn per flick. */
const TURN_COOLDOWN_MS = 350;
const LINE_PX = 16;

function overlap(page: DOMRect, box: DOMRect): number {
  return Math.max(0, Math.min(page.bottom, box.bottom) - Math.max(page.top, box.top));
}

/**
 * Makes a scroll box that holds the viewer's pages (`[data-page-index]`) show one at a time: the
 * page with most of the box is marked current, and wheel scrolling stays inside it and turns to
 * the next or previous page once its edge is reached. The pages stay where the scroll plugin
 * laid them out, so page numbers, zoom and the page bar keep working. Returns the cleanup.
 *
 * Only the wheel is turned into page turns; touch, the scrollbar and keys scroll as usual, over
 * blank space where the other pages are hidden.
 */
export function attachSinglePageView(viewport: HTMLElement): () => void {
  viewport.setAttribute(SINGLE_PAGE_ATTR, "");
  const pages = () => [...viewport.querySelectorAll<HTMLElement>(PAGE)];
  const pageNumber = (page: HTMLElement) => Number(page.dataset.pageIndex);

  const current = (): HTMLElement | null => {
    const box = viewport.getBoundingClientRect();
    let best: HTMLElement | null = null;
    let bestOverlap = -1;
    for (const page of pages()) {
      const shown = overlap(page.getBoundingClientRect(), box);
      // Pages in DOM order are top to bottom, so of several equally visible ones the topmost wins:
      // the page the scroll plugin just brought to the top, whose number the page bar shows.
      if (shown > bestOverlap + 1) {
        best = page;
        bestOverlap = shown;
      }
    }
    return best;
  };

  const mark = () => {
    const now = current();
    for (const page of pages()) {
      if (page === now) page.setAttribute(CURRENT_PAGE_ATTR, "");
      else page.removeAttribute(CURRENT_PAGE_ATTR);
    }
  };

  let frame = 0;
  const schedule = () => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      mark();
    });
  };

  let lastTurn = -Infinity;
  const onWheel = (event: WheelEvent) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.deltaY === 0) return;
    if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    const page = current();
    if (!page) return;
    const box = viewport.getBoundingClientRect();
    const shown = page.getBoundingClientRect();
    const direction = Math.sign(event.deltaY);
    const unit = event.deltaMode === 1 ? LINE_PX : event.deltaMode === 2 ? box.height : 1;
    // Page left beyond the box's edge in the scrolling direction.
    const room = direction > 0 ? shown.bottom - box.bottom : box.top - shown.top;
    event.preventDefault();
    if (room > 1) {
      viewport.scrollTop += direction * Math.min(Math.abs(event.deltaY) * unit, room);
      return;
    }
    const now = performance.now();
    if (now - lastTurn < TURN_COOLDOWN_MS) return;
    const target = pages().find((candidate) => pageNumber(candidate) === pageNumber(page) + direction);
    if (!target) return;
    lastTurn = now;
    const rect = target.getBoundingClientRect();
    // Going back into a tall page continues from its bottom, as scrolling up would.
    const lands = direction < 0 && rect.height > box.height ? rect.bottom - box.bottom : rect.top - box.top;
    viewport.scrollTop += lands;
    mark();
  };

  const observer = new MutationObserver(schedule);
  observer.observe(viewport, { childList: true, subtree: true });
  viewport.addEventListener("scroll", schedule, { passive: true });
  viewport.addEventListener("wheel", onWheel, { passive: false });
  window.addEventListener("resize", schedule);
  mark();

  return () => {
    if (frame) cancelAnimationFrame(frame);
    observer.disconnect();
    viewport.removeEventListener("scroll", schedule);
    viewport.removeEventListener("wheel", onWheel);
    window.removeEventListener("resize", schedule);
    viewport.removeAttribute(SINGLE_PAGE_ATTR);
    for (const page of pages()) page.removeAttribute(CURRENT_PAGE_ATTR);
  };
}
