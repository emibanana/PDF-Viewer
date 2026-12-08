import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MOMENTUM_GAP_MS,
  stopMomentumOnModifier,
} from "@editor/components/viewer/stopMomentumOnModifier";

describe("stopMomentumOnModifier", () => {
  const target = document.createElement("div");
  const reached = vi.fn();
  let stop: () => void;

  const wheel = (ctrlKey = false) =>
    target.dispatchEvent(
      new WheelEvent("wheel", { deltaY: 40, ctrlKey, bubbles: true }),
    );
  const pressCtrl = () =>
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Control" }));

  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout", "performance"],
    });
    document.body.append(target);
    target.addEventListener("wheel", reached);
    stop = stopMomentumOnModifier();
  });
  afterEach(() => {
    stop();
    target.removeEventListener("wheel", reached);
    target.remove();
    reached.mockClear();
    vi.useRealTimers();
  });

  it("swallows the rest of a coast once Ctrl is pressed", () => {
    wheel();
    vi.advanceTimersByTime(16);
    pressCtrl();
    reached.mockClear();
    for (let i = 0; i < 30; i++) {
      vi.advanceTimersByTime(16);
      wheel(true);
    }
    expect(reached).not.toHaveBeenCalled();
  });

  it("lets Ctrl+wheel through after the coast has ended", () => {
    wheel();
    pressCtrl();
    wheel(true);
    reached.mockClear();
    vi.advanceTimersByTime(MOMENTUM_GAP_MS + 1);
    wheel(true);
    expect(reached).toHaveBeenCalledTimes(1);
  });

  it("leaves Ctrl+wheel alone when nothing was scrolling", () => {
    wheel();
    vi.advanceTimersByTime(MOMENTUM_GAP_MS + 1);
    pressCtrl();
    reached.mockClear();
    wheel(true);
    expect(reached).toHaveBeenCalledTimes(1);
  });

  it("does not stop a zoom when Ctrl is pressed again", () => {
    wheel(true);
    pressCtrl();
    reached.mockClear();
    wheel(true);
    expect(reached).toHaveBeenCalledTimes(1);
  });
});
