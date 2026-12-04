import { describe, expect, it } from "vitest";
import { placeFloatingMenu } from "@editor/components/viewer/useFollowAnchor";

const viewport = { width: 1000, height: 800 };
const menu = { width: 200, height: 40 };

describe("placeFloatingMenu", () => {
  it("centres under the anchor when there is room", () => {
    const anchor = { top: 100, bottom: 200, left: 400, width: 200 };
    expect(placeFloatingMenu(anchor, menu, viewport, false)).toEqual({
      top: 208,
      left: 500,
      above: false,
    });
  });

  it("keeps the menu inside the left and right edges", () => {
    expect(
      placeFloatingMenu(
        { top: 100, bottom: 200, left: -50, width: 60 },
        menu,
        viewport,
        false,
      ).left,
    ).toBe(108);
    expect(
      placeFloatingMenu(
        { top: 100, bottom: 200, left: 960, width: 60 },
        menu,
        viewport,
        false,
      ).left,
    ).toBe(892);
  });

  it("flips above when there is no room below", () => {
    const anchor = { top: 600, bottom: 780, left: 400, width: 200 };
    expect(placeFloatingMenu(anchor, menu, viewport, false)).toMatchObject({
      above: true,
      top: 592,
    });
  });

  it("stays on screen when the anchor fills the window", () => {
    const anchor = { top: -100, bottom: 900, left: 400, width: 200 };
    const position = placeFloatingMenu(anchor, menu, viewport, false);
    expect(position.top).toBeLessThanOrEqual(viewport.height - 8 - menu.height);
  });
});
