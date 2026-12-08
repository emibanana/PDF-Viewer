/** A pause this long between wheel events ends a scroll's momentum. */
export const MOMENTUM_GAP_MS = 200;

/**
 * A flicked scroll keeps sending wheel events after the fingers leave, and they
 * carry whatever modifier is held by then. Pressing Ctrl/Cmd mid-coast must stop
 * the document, so the rest of that coast is swallowed instead of reaching the
 * zoom handlers. A pinch sends no key press and is unaffected. Returns the
 * cleanup.
 */
export function stopMomentumOnModifier(): () => void {
  let scrolledAt = -Infinity;
  let timer = 0;

  const release = () => {
    window.clearTimeout(timer);
    window.removeEventListener("wheel", swallow, true);
  };
  const holdThroughCoast = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(release, MOMENTUM_GAP_MS);
  };
  const swallow = (event: WheelEvent) => {
    if (event.cancelable) event.preventDefault();
    event.stopImmediatePropagation();
    holdThroughCoast();
  };
  const noteWheel = (event: WheelEvent) => {
    scrolledAt = event.ctrlKey || event.metaKey ? -Infinity : performance.now();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.repeat || (event.key !== "Control" && event.key !== "Meta"))
      return;
    if (performance.now() - scrolledAt > MOMENTUM_GAP_MS) return;
    // Added only now: a standing non-passive wheel listener on the window
    // would make every scroll wait for the main thread.
    window.addEventListener("wheel", swallow, {
      capture: true,
      passive: false,
    });
    holdThroughCoast();
  };

  window.addEventListener("wheel", noteWheel, { capture: true, passive: true });
  window.addEventListener("keydown", onKeyDown, true);
  return () => {
    release();
    window.removeEventListener("wheel", noteWheel, true);
    window.removeEventListener("keydown", onKeyDown, true);
  };
}
