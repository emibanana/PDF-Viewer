import { beforeEach, describe, expect, it } from "vitest";
import {
  MAX_SPLIT_ZOOM,
  MIN_SPLIT_ZOOM,
  closeSplitView,
  getSplitViewState,
  openSplitView,
  resetSplitZoom,
  rotateSplit,
  setSplitActivePane,
  setSplitFile,
  setSplitPercent,
  setSplitReadout,
  toggleSplitView,
  zoomSplitIn,
  zoomSplitOut,
} from "./splitViewStore";

beforeEach(() => {
  openSplitView();
  closeSplitView();
});

describe("split view zoom", () => {
  it("steps in and out and returns to fit width", () => {
    zoomSplitIn();
    expect(getSplitViewState().zoom).toBeGreaterThan(1);
    zoomSplitOut();
    zoomSplitOut();
    expect(getSplitViewState().zoom).toBeLessThan(1);
    resetSplitZoom();
    expect(getSplitViewState().zoom).toBe(1);
  });

  it("stays within its limits", () => {
    for (let i = 0; i < 60; i++) zoomSplitIn();
    expect(getSplitViewState().zoom).toBe(MAX_SPLIT_ZOOM);
    for (let i = 0; i < 120; i++) zoomSplitOut();
    expect(getSplitViewState().zoom).toBe(MIN_SPLIT_ZOOM);
  });

  it("turns a typed percentage into the multiple that draws the pages at it", () => {
    setSplitReadout({ page: 1, pageCount: 4, percent: 80 });
    setSplitPercent(120);
    expect(getSplitViewState().zoom).toBeCloseTo(1.5);
  });

  it("ignores a typed percentage before the pane has reported its own", () => {
    setSplitReadout({ page: 1, pageCount: 0, percent: 0 });
    setSplitPercent(120);
    expect(getSplitViewState().zoom).toBe(1);
  });
});

describe("split view rotation", () => {
  it("turns a quarter at a time and wraps in both directions", () => {
    rotateSplit(90);
    expect(getSplitViewState().rotation).toBe(90);
    rotateSplit(-90);
    rotateSplit(-90);
    expect(getSplitViewState().rotation).toBe(270);
    rotateSplit(90);
    rotateSplit(90);
    expect(getSplitViewState().rotation).toBe(90);
  });
});

describe("split view lifecycle", () => {
  it("forgets zoom, rotation, page and the pointed-at pane when closed", () => {
    openSplitView();
    zoomSplitIn();
    rotateSplit(90);
    setSplitActivePane("split");
    setSplitReadout({ page: 3, pageCount: 9, percent: 140 });
    closeSplitView();
    expect(getSplitViewState()).toMatchObject({
      open: false,
      activePane: "main",
      zoom: 1,
      rotation: 0,
      page: 1,
      pageCount: 0,
    });
  });

  it("keeps the chosen file and link setting across a close", () => {
    setSplitFile("file-b");
    closeSplitView();
    expect(getSplitViewState().fileId).toBe("file-b");
    expect(getSplitViewState().sync).toBe(true);
  });

  it("starts the page readout over when the second pane changes document", () => {
    setSplitReadout({ page: 5, pageCount: 9, percent: 100 });
    setSplitFile("file-c");
    expect(getSplitViewState()).toMatchObject({ page: 1, pageCount: 0 });
  });

  it("toggles", () => {
    toggleSplitView();
    expect(getSplitViewState().open).toBe(true);
    toggleSplitView();
    expect(getSplitViewState().open).toBe(false);
  });
});
