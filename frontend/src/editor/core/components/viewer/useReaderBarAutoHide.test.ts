import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CLICK_SETTLE_MS,
  useReaderBarAutoHide,
} from "@editor/components/viewer/useReaderBarAutoHide";

describe("useReaderBarAutoHide", () => {
  let viewer: HTMLElement;
  let viewport: HTMLElement;

  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = `<div id="viewer"><div data-viewer-viewport><p>page</p><a href="#x">link</a></div></div>`;
    viewer = document.getElementById("viewer")!;
    viewport = viewer.firstElementChild as HTMLElement;
    viewer.getBoundingClientRect = () => ({ bottom: 800 }) as DOMRect;
  });
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = "";
  });

  const mount = (enabled = true) => {
    const ref = { current: viewer };
    return renderHook(
      (props: { enabled: boolean }) => useReaderBarAutoHide(ref, props.enabled),
      { initialProps: { enabled } },
    );
  };
  const press = (selector: string, { dx = 0, y = 100, detail = 1 } = {}) => {
    const target = viewport.querySelector(selector)!;
    const at = { bubbles: true, button: 0, clientX: 10, clientY: y, detail };
    act(() => {
      target.dispatchEvent(new MouseEvent("pointerdown", at));
      target.dispatchEvent(
        new MouseEvent("click", { ...at, clientX: 10 + dx }),
      );
    });
  };
  const settle = () => act(() => vi.advanceTimersByTime(CLICK_SETTLE_MS));
  const move = (y: number) =>
    act(() => {
      viewport.dispatchEvent(
        new MouseEvent("pointermove", { bubbles: true, clientY: y }),
      );
    });

  it("hides and shows on plain clicks, and shows on scroll", () => {
    const { result } = mount();
    press("p");
    settle();
    expect(result.current).toBe(true);
    press("p");
    settle();
    expect(result.current).toBe(false);
    press("p");
    settle();
    act(() => void viewport.dispatchEvent(new Event("scroll")));
    expect(result.current).toBe(false);
  });

  it("ignores links, drags, double clicks, open menus and armed tools", () => {
    const { result } = mount();
    press("a");
    settle();
    press("p", { dx: 40 });
    settle();
    press("p");
    press("p", { detail: 2 });
    settle();
    viewport.setAttribute("data-annotation-draw-armed", "true");
    press("p");
    settle();
    viewport.removeAttribute("data-annotation-draw-armed");
    document.body.insertAdjacentHTML(
      "beforeend",
      "<div data-text-selection-menu></div>",
    );
    press("p");
    settle();
    expect(result.current).toBe(false);
  });

  it("comes back when the pointer nears the bottom, unless it hid from there", () => {
    const { result } = mount();
    press("p", { y: 780 });
    settle();
    move(781);
    expect(result.current).toBe(true);
    move(300);
    move(781);
    expect(result.current).toBe(false);
  });

  it("does nothing outside the reader and shows the bar on leaving it", () => {
    const { result, rerender } = mount(false);
    press("p");
    settle();
    expect(result.current).toBe(false);
    rerender({ enabled: true });
    press("p");
    settle();
    expect(result.current).toBe(true);
    rerender({ enabled: false });
    expect(result.current).toBe(false);
  });
});
