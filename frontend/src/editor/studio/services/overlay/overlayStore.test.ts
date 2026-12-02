import { beforeEach, describe, expect, it } from "vitest";
import { getSplitViewState, openSplitView, closeSplitView } from "../splitView/splitViewStore";
import {
  MAX_OVERLAY_ZOOM,
  closeOverlay,
  getOverlayState,
  nudgeOverlay,
  openOverlay,
  resetOverlayNudge,
  resetOverlayStore,
  setOverlayBalance,
  setOverlayFile,
  setOverlayMode,
  setOverlayOtherPage,
  setOverlayPercent,
  setOverlayReadout,
  swapOverlayRoles,
  toggleOverlay,
  zoomOverlayIn,
} from "./overlayStore";

beforeEach(() => {
  resetOverlayStore();
  closeSplitView();
});

describe("overlay store", () => {
  it("opening closes the split view", () => {
    openSplitView();
    openOverlay();
    expect(getOverlayState().open).toBe(true);
    expect(getSplitViewState().open).toBe(false);
  });

  it("toggles, and closing resets paging, nudge and zoom but keeps mode and file", () => {
    toggleOverlay();
    setOverlayFile("b");
    setOverlayMode("changes");
    setOverlayOtherPage(3, 5);
    nudgeOverlay(1, -0.5);
    zoomOverlayIn();
    toggleOverlay();
    const closed = getOverlayState();
    expect(closed.open).toBe(false);
    expect(closed).toMatchObject({ fileId: "b", mode: "changes", pageShift: 0, offsetXmm: 0, offsetYmm: 0, zoom: 1 });
  });

  it("keeps the chosen page pairing as a shift from the viewer's page", () => {
    openOverlay();
    setOverlayOtherPage(4, 2);
    expect(getOverlayState().pageShift).toBe(-2);
    setOverlayFile("c");
    expect(getOverlayState().pageShift).toBe(0);
  });

  it("nudges on a 0.1 mm grid and resets", () => {
    for (let step = 0; step < 3; step++) nudgeOverlay(0.1, 0);
    expect(getOverlayState().offsetXmm).toBe(0.3);
    resetOverlayNudge();
    expect(getOverlayState().offsetXmm).toBe(0);
  });

  it("swaps roles and clamps the balance", () => {
    swapOverlayRoles();
    expect(getOverlayState().swapped).toBe(true);
    setOverlayBalance(2);
    expect(getOverlayState().balance).toBe(1);
  });

  it("zooms to a percent of the page's own width, within the cap", () => {
    setOverlayReadout({ percent: 50, otherPageCount: 3 });
    setOverlayPercent(100);
    expect(getOverlayState().zoom).toBe(2);
    setOverlayPercent(100_000);
    expect(getOverlayState().zoom).toBe(MAX_OVERLAY_ZOOM);
  });

  it("close is a no-op while closed", () => {
    const before = getOverlayState();
    closeOverlay();
    expect(getOverlayState()).toBe(before);
  });
});
