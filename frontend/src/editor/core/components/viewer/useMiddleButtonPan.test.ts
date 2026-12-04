import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useMiddleButtonPan } from "@editor/components/viewer/useMiddleButtonPan";

describe("useMiddleButtonPan", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("cancels the middle mousedown on the viewport and scrolls it by the drag", () => {
    const viewport = document.createElement("div");
    viewport.setAttribute("data-viewer-viewport", "");
    document.body.append(viewport);
    viewport.scrollTop = 200;
    viewport.scrollLeft = 50;
    renderHook(() => useMiddleButtonPan());

    const down = new MouseEvent("mousedown", {
      button: 1,
      buttons: 4,
      clientX: 100,
      clientY: 100,
      bubbles: true,
      cancelable: true,
    });
    viewport.dispatchEvent(down);
    window.dispatchEvent(
      new MouseEvent("mousemove", {
        buttons: 4,
        clientX: 90,
        clientY: 60,
        bubbles: true,
      }),
    );
    window.dispatchEvent(
      new MouseEvent("mouseup", { button: 1, bubbles: true }),
    );

    expect(down.defaultPrevented).toBe(true);
    expect(viewport.scrollTop).toBe(240);
    expect(viewport.scrollLeft).toBe(60);
  });

  it("leaves other buttons and other elements alone", () => {
    const outside = document.createElement("div");
    document.body.append(outside);
    renderHook(() => useMiddleButtonPan());
    const down = new MouseEvent("mousedown", {
      button: 1,
      bubbles: true,
      cancelable: true,
    });
    outside.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(false);
  });

  it("keeps a middle press's pointer events from the page layers, and nothing else's", () => {
    const viewport = document.createElement("div");
    viewport.setAttribute("data-viewer-viewport", "");
    const page = document.createElement("div");
    viewport.append(page);
    document.body.append(viewport);
    renderHook(() => useMiddleButtonPan());
    const seen = vi.fn();
    for (const type of ["pointerdown", "pointermove", "pointerup"])
      page.addEventListener(type, seen);
    const fire = (type: string, init: PointerEventInit) =>
      page.dispatchEvent(
        new PointerEvent(type, { bubbles: true, cancelable: true, ...init }),
      );

    fire("pointerdown", { button: 1, buttons: 4 });
    fire("pointermove", { buttons: 4 });
    fire("pointerup", { button: 1 });
    expect(seen).not.toHaveBeenCalled();

    fire("pointerdown", { button: 0, buttons: 1 });
    fire("pointermove", { buttons: 1 });
    fire("pointerup", { button: 0 });
    expect(seen).toHaveBeenCalledTimes(3);
  });
});
