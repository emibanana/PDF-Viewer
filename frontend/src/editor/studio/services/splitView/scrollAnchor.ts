/** A page's vertical extent inside a scroll container, in the container's scroll coordinates. */
export interface PageBox {
  index: number;
  top: number;
  height: number;
}

/** A scroll position expressed as "this far down this page", which means the same in two documents at any zoom. */
export interface ScrollAnchor {
  index: number;
  fraction: number;
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/**
 * The page at the top edge of the viewport and how far down it the edge sits. A gap between
 * pages counts as the end of the page above it; above the first page is its top. `boxes` must be
 * in page order.
 */
export function anchorAt(boxes: readonly PageBox[], scrollTop: number): ScrollAnchor | null {
  if (boxes.length === 0) return null;
  let found = boxes[0];
  for (const box of boxes) {
    if (box.top > scrollTop) break;
    found = box;
  }
  return { index: found.index, fraction: found.height > 0 ? clamp01((scrollTop - found.top) / found.height) : 0 };
}

/** The scroll position that puts `anchor` at the top edge; an index past the last page lands on the last one. */
export function scrollTopFor(boxes: readonly PageBox[], anchor: ScrollAnchor): number | null {
  if (boxes.length === 0) return null;
  const box = boxes.find((candidate) => candidate.index === anchor.index) ?? boxes[boxes.length - 1];
  return box.top + clamp01(anchor.fraction) * box.height;
}

/**
 * Maps a layout in some other unit onto scroll pixels using one page whose real position is known
 * (a page on screen). The viewer's layout is not in screen pixels (it ignores zoom and the space
 * above the first page), but every page in it scales and shifts together.
 */
export function calibrateLayout(layout: readonly PageBox[], measured: PageBox): PageBox[] | null {
  const reference = layout.find((box) => box.index === measured.index);
  if (!reference || reference.height <= 0) return null;
  const scale = measured.height / reference.height;
  return layout.map((box) => ({
    index: box.index,
    top: measured.top + (box.top - reference.top) * scale,
    height: box.height * scale,
  }));
}

/** Whether two scroll positions are close enough that one is the echo of setting the other. */
export function isEcho(current: number, expected: number | null, tolerance = 2): boolean {
  return expected !== null && Math.abs(current - expected) <= tolerance;
}
