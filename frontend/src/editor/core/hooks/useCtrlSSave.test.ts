import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useCtrlSSave } from "@editor/hooks/useCtrlSSave";

function press(init: KeyboardEventInit, target: EventTarget = document.body) {
  const event = new KeyboardEvent("keydown", {
    key: "s",
    ctrlKey: true,
    bubbles: true,
    cancelable: true,
    ...init,
  });
  target.dispatchEvent(event);
  return event;
}

describe("useCtrlSSave", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = "";
  });

  it("saves after the field being typed in has committed, and takes the key from the browser", async () => {
    const save = vi.fn(async () => {});
    renderHook(() => useCtrlSSave(save, true));
    const event = press({});
    expect(event.defaultPrevented).toBe(true);
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(500);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("still sees the key when a panel stops it from bubbling", async () => {
    const save = vi.fn(async () => {});
    renderHook(() => useCtrlSSave(save, true));
    const panel = document.createElement("div");
    panel.addEventListener("keydown", (event) => event.stopPropagation());
    document.body.append(panel);
    press({}, panel);
    await vi.advanceTimersByTimeAsync(500);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("runs one more save after the current one when pressed again meanwhile", async () => {
    let release = () => {};
    const save = vi.fn(
      () => new Promise<void>((resolve) => (release = resolve)),
    );
    renderHook(() => useCtrlSSave(save, true));
    press({});
    await vi.advanceTimersByTimeAsync(500);
    press({});
    press({});
    await vi.advanceTimersByTimeAsync(500);
    expect(save).toHaveBeenCalledTimes(1);

    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(save).toHaveBeenCalledTimes(2);
    release();
  });

  it("does nothing while disabled, but still keeps the browser's own save dialog away", async () => {
    const save = vi.fn(async () => {});
    renderHook(() => useCtrlSSave(save, false));
    const event = press({});
    await vi.advanceTimersByTimeAsync(500);
    expect(event.defaultPrevented).toBe(true);
    expect(save).not.toHaveBeenCalled();
  });

  it("Ctrl+Shift+S runs Save as", async () => {
    const save = vi.fn(async () => {});
    const saveAs = vi.fn(async () => {});
    renderHook(() => useCtrlSSave(save, true, saveAs));
    press({ shiftKey: true });
    await vi.advanceTimersByTimeAsync(500);
    expect(saveAs).toHaveBeenCalledTimes(1);
    expect(save).not.toHaveBeenCalled();
  });
});
