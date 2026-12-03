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
  rotateOverlayFile,
  setOverlayBalance,
  setOverlayFile,
  setOverlayLinked,
  setOverlayMode,
  setOverlayPage,
  setOverlayPercent,
  setOverlayReadout,
  swapOverlayFiles,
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

  it("closing resets paging, nudge and zoom but keeps files, mode, link and rotations", () => {
    toggleOverlay();
    setOverlayFile("a", "a1");
    setOverlayFile("b", "b1");
    setOverlayMode("changes");
    setOverlayLinked(false);
    rotateOverlayFile("b1", 90);
    setOverlayPage("b", 5);
    nudgeOverlay(1, -0.5);
    zoomOverlayIn();
    toggleOverlay();
    expect(getOverlayState()).toMatchObject({
      open: false,
      fileA: "a1",
      fileB: "b1",
      mode: "changes",
      linked: false,
      rotations: { b1: 90 },
      pageA: 1,
      pageB: 1,
      offsetXmm: 0,
      offsetYmm: 0,
      zoom: 1,
    });
  });

  it("pages both files together while linked, one at a time when not", () => {
    openOverlay();
    setOverlayPage("a", 4);
    expect(getOverlayState()).toMatchObject({ pageA: 4, pageB: 4 });
    setOverlayPage("b", 2);
    expect(getOverlayState()).toMatchObject({ pageA: 2, pageB: 2 });
    setOverlayLinked(false);
    setOverlayPage("b", 7);
    expect(getOverlayState()).toMatchObject({ pageA: 2, pageB: 7 });
  });

  it("linking again pairs file 2 with file 1's page", () => {
    setOverlayLinked(false);
    setOverlayPage("a", 3);
    setOverlayPage("b", 9);
    setOverlayLinked(true);
    expect(getOverlayState()).toMatchObject({ pageA: 3, pageB: 3 });
  });

  it("choosing a file restarts its pages, both while linked", () => {
    setOverlayPage("a", 6);
    setOverlayFile("b", "c");
    expect(getOverlayState()).toMatchObject({ fileB: "c", pageA: 1, pageB: 1 });
  });

  it("turns files separately and remembers each", () => {
    rotateOverlayFile("a", 90);
    rotateOverlayFile("a", 270);
    rotateOverlayFile("b", -90);
    expect(getOverlayState().rotations).toEqual({ a: 0, b: 270 });
  });

  it("swaps the files with their pages", () => {
    setOverlayLinked(false);
    setOverlayPage("a", 2);
    setOverlayPage("b", 5);
    swapOverlayFiles("x", "y");
    expect(getOverlayState()).toMatchObject({ fileA: "y", fileB: "x", pageA: 5, pageB: 2 });
  });

  it("nudges on a 0.1 mm grid and resets", () => {
    for (let step = 0; step < 3; step++) nudgeOverlay(0.1, 0);
    expect(getOverlayState().offsetXmm).toBe(0.3);
    resetOverlayNudge();
    expect(getOverlayState().offsetXmm).toBe(0);
  });

  it("clamps the balance", () => {
    setOverlayBalance(2);
    expect(getOverlayState().balance).toBe(1);
  });

  it("zooms to a percent of the page's own width, within the cap", () => {
    setOverlayReadout({ percent: 50, pageCountA: 3, pageCountB: 3 });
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
