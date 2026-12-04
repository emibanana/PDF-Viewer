const PAGE = "[data-page-index]";
/** A trackpad's inertia fires wheel events for a second or more; one page turn per flick. */
const TURN_COOLDOWN_MS = 350;
const LINE_PX = 16;

function overlap(page: DOMRect, box: DOMRect): number {
  return Math.max(0, Math.min(page.bottom, box.bottom) - Math.max(page.top, box.top));
}

/**
 * Makes a scroll box that holds the viewer's pages (`[data-page-index]`) read one page at a time.
 * Nothing is hidden: the pages are the scroll plugin's own, fitted to the box by the caller, and
 * the wheel only decides when to turn. It scrolls inside the page in view and, once that page's
 * edge is reached, moves to the next or previous page and centres it, so page numbers, zoom, the
 * page bar and every tool keep working on real pages. Returns the cleanup.
 *
 * Only the wheel is turned into page turns; touch, the scrollbar and keys scroll as usual.
 */
export function attachSinglePageView(viewport: HTMLElement): () => void {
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
    // A page that fits the box is centred in it; a taller one is entered at the edge it is reached
    // from, as scrolling would.
    const lands =
      rect.height <= box.height
        ? rect.top - box.top - (box.height - rect.height) / 2
        : direction < 0
          ? rect.bottom - box.bottom
          : rect.top - box.top;
    viewport.scrollTop += lands;
  };

  viewport.addEventListener("wheel", onWheel, { passive: false });
  return () => viewport.removeEventListener("wheel", onWheel);
}
