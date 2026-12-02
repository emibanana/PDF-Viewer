import { describe, expect, it } from "vitest";
import {
  MAX_EDIT_PIXELS,
  POLLS_BEFORE_LOST,
  createChangeDetector,
  exceedsEditPixels,
  type ScratchState,
} from "./externalEditWatch";

const present = (size: number, modifiedMs: number): ScratchState => ({
  availability: "present",
  size,
  modifiedMs,
});
const GONE: ScratchState = { availability: "gone" };

describe("createChangeDetector", () => {
  it("stays idle while the file is untouched", () => {
    const detector = createChangeDetector(present(100, 1));
    expect(detector.observe(present(100, 1))).toBe("idle");
    expect(detector.observe(present(100, 1))).toBe("idle");
  });

  it("reads a change only after it held for two polls", () => {
    const detector = createChangeDetector(present(100, 1));
    expect(detector.observe(present(150, 2))).toBe("idle");
    expect(detector.observe(present(150, 2))).toBe("read");
    expect(detector.observe(present(150, 2))).toBe("idle");
  });

  it("waits while the editor is still writing", () => {
    const detector = createChangeDetector(present(100, 1));
    expect(detector.observe(present(40, 2))).toBe("idle");
    expect(detector.observe(present(90, 3))).toBe("idle");
    expect(detector.observe(present(160, 4))).toBe("idle");
    expect(detector.observe(present(160, 4))).toBe("read");
  });

  it("reads each of several saves in sequence", () => {
    const detector = createChangeDetector(present(100, 1));
    detector.observe(present(120, 2));
    expect(detector.observe(present(120, 2))).toBe("read");
    detector.observe(present(130, 3));
    expect(detector.observe(present(130, 3))).toBe("read");
  });

  it("notices a save that keeps the size but changes the time", () => {
    const detector = createChangeDetector(present(100, 1));
    detector.observe(present(100, 2));
    expect(detector.observe(present(100, 2))).toBe("read");
  });

  it("ignores a change that reverts before settling", () => {
    const detector = createChangeDetector(present(100, 1));
    expect(detector.observe(present(150, 2))).toBe("idle");
    expect(detector.observe(present(100, 1))).toBe("idle");
    expect(detector.observe(present(100, 1))).toBe("idle");
  });

  it("survives a save that removes and recreates the file", () => {
    const detector = createChangeDetector(present(100, 1));
    for (let i = 0; i < POLLS_BEFORE_LOST - 1; i++) {
      expect(detector.observe(GONE)).toBe("idle");
    }
    expect(detector.observe(present(150, 2))).toBe("idle");
    expect(detector.observe(present(150, 2))).toBe("read");
  });

  it("reports the file lost once it stays missing", () => {
    const detector = createChangeDetector(present(100, 1));
    const verdicts = Array.from({ length: POLLS_BEFORE_LOST }, () => detector.observe({ availability: "unavailable" }));
    expect(verdicts.at(-1)).toBe("lost");
    expect(verdicts.slice(0, -1).every((v) => v === "idle")).toBe(true);
  });
});

describe("exceedsEditPixels", () => {
  it("accepts a large photo and refuses a gigapixel scan", () => {
    expect(exceedsEditPixels(6000, 4000)).toBe(false);
    expect(exceedsEditPixels(MAX_EDIT_PIXELS, 2)).toBe(true);
  });
});
