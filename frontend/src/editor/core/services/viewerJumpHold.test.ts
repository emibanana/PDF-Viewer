import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  holdViewerJump,
  isViewerJumpHeld,
} from "@editor/services/viewerJumpHold";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.runAllTimers();
  vi.useRealTimers();
});

describe("holdViewerJump", () => {
  it("is held from the call until shortly after the release", () => {
    expect(isViewerJumpHeld()).toBe(false);
    const release = holdViewerJump();
    expect(isViewerJumpHeld()).toBe(true);
    release();
    expect(isViewerJumpHeld()).toBe(true);
    vi.advanceTimersByTime(400);
    expect(isViewerJumpHeld()).toBe(false);
  });

  it("stays held until every hold is released", () => {
    const first = holdViewerJump();
    const second = holdViewerJump();
    first();
    vi.advanceTimersByTime(400);
    expect(isViewerJumpHeld()).toBe(true);
    second();
    vi.advanceTimersByTime(400);
    expect(isViewerJumpHeld()).toBe(false);
  });

  it("counts a release once however often it is called", () => {
    const first = holdViewerJump();
    const second = holdViewerJump();
    first();
    first();
    vi.advanceTimersByTime(400);
    expect(isViewerJumpHeld()).toBe(true);
    second();
    vi.advanceTimersByTime(400);
    expect(isViewerJumpHeld()).toBe(false);
  });
});
