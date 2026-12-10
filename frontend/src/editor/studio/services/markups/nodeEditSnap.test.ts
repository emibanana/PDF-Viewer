// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PdfAnnotationSubtype } from "@embedpdf/models";
import type { PdfAnnotationObject } from "@embedpdf/models";
import { snapVertexEdit } from "./nodeEditSnap";
import { buildSnapIndex } from "./snapGeometry";
import { resetSnapForTests, seedSnapIndexForTests, setSnapZoom } from "./snapStore";

const line = {
  type: PdfAnnotationSubtype.LINE,
  pageIndex: 0,
  linePoints: { start: { x: 0, y: 0 }, end: { x: 50, y: 50 } },
} as unknown as PdfAnnotationObject;

const edit = (end: { x: number; y: number }) =>
  ({ linePoints: { start: { x: 0, y: 0 }, end } }) as Partial<PdfAnnotationObject>;

const endOf = (changes: Partial<PdfAnnotationObject>) =>
  (changes as { linePoints: { end: { x: number; y: number } } }).linePoints.end;

describe("snapping a dragged node", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetSnapForTests();
    setSnapZoom(1);
    seedSnapIndexForTests(
      0,
      buildSnapIndex([{ a: { x: 100, y: 100 }, b: { x: 200, y: 100 }, endA: true, endB: true }]),
    );
  });

  afterEach(() => {
    window.dispatchEvent(new PointerEvent("pointerup"));
    vi.runAllTimers();
    vi.useRealTimers();
  });

  it("pulls the dragged point onto a drawing endpoint in reach", () => {
    expect(endOf(snapVertexEdit(line, edit({ x: 104, y: 97 }), false))).toEqual({ x: 100, y: 100 });
  });

  it("leaves the point where the pointer put it when free or out of reach", () => {
    expect(endOf(snapVertexEdit(line, edit({ x: 104, y: 97 }), true))).toEqual({ x: 104, y: 97 });
    expect(endOf(snapVertexEdit(line, edit({ x: 60, y: 60 }), false))).toEqual({ x: 60, y: 60 });
  });

  it("hides the OS cursor while the pointer is held, and not after the release", () => {
    window.dispatchEvent(new PointerEvent("pointerdown"));
    snapVertexEdit(line, edit({ x: 104, y: 97 }), false);
    expect(document.documentElement.classList.contains("markup-node-snapping")).toBe(true);
    window.dispatchEvent(new PointerEvent("pointerup"));
    vi.runAllTimers();
    expect(document.documentElement.classList.contains("markup-node-snapping")).toBe(false);
    snapVertexEdit(line, edit({ x: 104, y: 97 }), false);
    expect(document.documentElement.classList.contains("markup-node-snapping")).toBe(false);
  });
});
