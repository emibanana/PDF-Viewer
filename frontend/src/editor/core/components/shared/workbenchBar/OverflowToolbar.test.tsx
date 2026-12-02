import { describe, expect, it } from "vitest";
import { visibleCount } from "@editor/components/shared/workbenchBar/OverflowToolbar";

describe("visibleCount", () => {
  const icons = [24, 24, 24, 24, 24];

  it("shows everything when the row has room", () => {
    expect(visibleCount(icons, 200)).toBe(5);
    expect(visibleCount(icons, 128)).toBe(5);
  });

  it("folds from the end and keeps room for the trigger", () => {
    // 3 icons (76px) + gap + trigger (24px) = 102px
    expect(visibleCount(icons, 104)).toBe(3);
    expect(visibleCount(icons, 76)).toBe(2);
  });

  it("folds everything when only the trigger fits", () => {
    expect(visibleCount(icons, 30)).toBe(0);
    expect(visibleCount(icons, 0)).toBe(0);
  });
});
