// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { attachSinglePageView, CURRENT_PAGE_ATTR, SINGLE_PAGE_ATTR } from "./singlePageView";

const PAGE_HEIGHT = 100;
const BOX_HEIGHT = 100;

/** Three stacked pages in a box that scrolls; layout is faked because jsdom has none. */
function build(pageHeight = PAGE_HEIGHT) {
  const viewport = document.createElement("div");
  let scrollTop = 0;
  Object.defineProperty(viewport, "scrollTop", { get: () => scrollTop, set: (value: number) => (scrollTop = value) });
  const rect = (top: number, height: number) => ({ top, bottom: top + height, height, left: 0, right: 0, width: 0 }) as DOMRect;
  viewport.getBoundingClientRect = () => rect(0, BOX_HEIGHT);
  const pages = [0, 1, 2].map((index) => {
    const page = document.createElement("div");
    page.dataset.pageIndex = String(index);
    page.getBoundingClientRect = () => rect(index * pageHeight - scrollTop, pageHeight);
    viewport.append(page);
    return page;
  });
  document.body.append(viewport);
  return { viewport, pages, scrollTop: () => scrollTop };
}

const wheel = (viewport: HTMLElement, deltaY: number) => {
  const event = new WheelEvent("wheel", { deltaY, cancelable: true, bubbles: true });
  viewport.dispatchEvent(event);
  return event;
};

describe("attachSinglePageView", () => {
  let detach: () => void;
  beforeEach(() => {
    vi.spyOn(performance, "now").mockReturnValue(0);
  });
  afterEach(() => {
    detach?.();
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("marks the page that fills the box and clears the marks on cleanup", () => {
    const { viewport, pages } = build();
    detach = attachSinglePageView(viewport);
    expect(viewport.hasAttribute(SINGLE_PAGE_ATTR)).toBe(true);
    expect(pages.map((page) => page.hasAttribute(CURRENT_PAGE_ATTR))).toEqual([true, false, false]);
    detach();
    expect(viewport.hasAttribute(SINGLE_PAGE_ATTR)).toBe(false);
    expect(pages.some((page) => page.hasAttribute(CURRENT_PAGE_ATTR))).toBe(false);
  });

  it("turns to the next page on a wheel step when the page fits, and back again after the cooldown", () => {
    const { viewport, pages, scrollTop } = build();
    detach = attachSinglePageView(viewport);
    const down = wheel(viewport, 40);
    expect(down.defaultPrevented).toBe(true);
    expect(scrollTop()).toBe(PAGE_HEIGHT);
    expect(pages[1].hasAttribute(CURRENT_PAGE_ATTR)).toBe(true);
    expect(pages[0].hasAttribute(CURRENT_PAGE_ATTR)).toBe(false);

    wheel(viewport, -40);
    expect(scrollTop()).toBe(PAGE_HEIGHT);
    vi.spyOn(performance, "now").mockReturnValue(1000);
    wheel(viewport, -40);
    expect(scrollTop()).toBe(0);
  });

  it("scrolls inside a page taller than the box before turning", () => {
    const { viewport, scrollTop } = build(250);
    detach = attachSinglePageView(viewport);
    wheel(viewport, 80);
    expect(scrollTop()).toBe(80);
    wheel(viewport, 500);
    expect(scrollTop()).toBe(150);
  });

  it("leaves zoom and sideways wheels alone", () => {
    const { viewport, scrollTop } = build();
    detach = attachSinglePageView(viewport);
    const zoom = new WheelEvent("wheel", { deltaY: 40, ctrlKey: true, cancelable: true });
    viewport.dispatchEvent(zoom);
    const sideways = new WheelEvent("wheel", { deltaX: 80, deltaY: 10, cancelable: true });
    viewport.dispatchEvent(sideways);
    expect(zoom.defaultPrevented).toBe(false);
    expect(sideways.defaultPrevented).toBe(false);
    expect(scrollTop()).toBe(0);
  });
});

describe("when several pages fit the box", () => {
  it("marks the topmost of equally visible pages", () => {
    const viewport = document.createElement("div");
    const rect = (top: number, height: number) => ({ top, bottom: top + height, height, left: 0, right: 0, width: 0 }) as DOMRect;
    viewport.getBoundingClientRect = () => rect(0, 300);
    const pages = [0, 1, 2].map((index) => {
      const page = document.createElement("div");
      page.dataset.pageIndex = String(index);
      page.getBoundingClientRect = () => rect(index * 100 + (index === 2 ? 0.4 : 0), 100);
      viewport.append(page);
      return page;
    });
    document.body.append(viewport);
    const detach = attachSinglePageView(viewport);
    expect(pages.map((page) => page.hasAttribute(CURRENT_PAGE_ATTR))).toEqual([true, false, false]);
    detach();
    document.body.innerHTML = "";
  });
});
