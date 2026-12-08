// When the user last scrolled or touched an input, so main-thread work that can
// wait (font fitting, first page paints) stays out of the way while they do.

let scrolledAt = -Infinity;
let inputAt = -Infinity;

if (typeof window !== "undefined") {
  const options = { capture: true, passive: true } as const;
  const scrolled = () => {
    scrolledAt = inputAt = performance.now();
  };
  const input = () => {
    inputAt = performance.now();
  };
  for (const type of ["wheel", "scroll", "touchmove"])
    window.addEventListener(type, scrolled, options);
  for (const type of ["keydown", "pointerdown", "pointermove"])
    window.addEventListener(type, input, options);
}

const SCROLL_QUIET_MS = 150;
const INPUT_QUIET_MS = 250;

/** Milliseconds still to wait before scrolling counts as stopped; 0 once it has. */
export const scrollBusyFor = (): number =>
  Math.max(0, scrolledAt + SCROLL_QUIET_MS - performance.now());

/** Milliseconds still to wait before the user counts as idle; 0 once they are. */
export const inputBusyFor = (): number =>
  Math.max(0, inputAt + INPUT_QUIET_MS - performance.now());

/** Runs `paint` now, or once scrolling stops. Returns the cancel. */
export function afterScrolling(paint: () => void): () => void {
  let timer = 0;
  const attempt = () => {
    const wait = scrollBusyFor();
    if (wait > 0) timer = window.setTimeout(attempt, wait);
    else paint();
  };
  attempt();
  return () => window.clearTimeout(timer);
}
