// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PdfAnnotationBorderStyle, PdfAnnotationSubtype } from "@embedpdf/models";
import type { AnnotationRendererProps } from "@embedpdf/plugin-annotation/react";
import { DIMENSION_RENDERER, DimensionAnnotation } from "./DimensionAnnotation";
import { resetDimensionExtrasForTests } from "../../../services/markups/dimensionExtras";

vi.mock("../../../services/markups/markupController", () => ({ updateMarkup: vi.fn() }));

const object = (extra: Record<string, unknown> = {}) => ({
  id: "len-1",
  pageIndex: 0,
  type: PdfAnnotationSubtype.LINE,
  rect: { origin: { x: -2, y: -18 }, size: { width: 76, height: 22 } },
  linePoints: { start: { x: 0, y: 0 }, end: { x: 72, y: 0 } },
  strokeColor: "#e53935",
  color: "#e53935",
  strokeWidth: 1,
  strokeStyle: PdfAnnotationBorderStyle.SOLID,
  opacity: 1,
  custom: { markup: { v: 1, kind: "length" } },
  ...extra,
});

const props = (current: object, extra: Partial<AnnotationRendererProps> = {}) =>
  ({ currentObject: current, isSelected: false, isEditing: false, scale: 2, pageIndex: 0, documentId: "d", onClick: vi.fn(), appearanceActive: false, ...extra }) as unknown as AnnotationRendererProps;

afterEach(() => {
  cleanup();
  resetDimensionExtrasForTests();
});

describe("DimensionAnnotation", () => {
  it("draws the value as a caption, with the leaders and both arrowheads", () => {
    const wide = object({ linePoints: { start: { x: 0, y: 0 }, end: { x: 200, y: 0 } } });
    const { container, getByTestId } = render(<DimensionAnnotation {...props(wide)} />);
    expect(getByTestId("dimension-caption").textContent).toBe("70.56 mm");
    const paths = Array.from(container.querySelectorAll("path")).map((path) => path.getAttribute("d") ?? "");
    const visible = paths[1];
    expect(visible.match(/M/g)).toHaveLength(4);
    const arrows = paths[2];
    expect(arrows.match(/Z/g)).toHaveLength(2);
  });

  it("sizes the svg to the rect at the current zoom", () => {
    const { getByTestId } = render(<DimensionAnnotation {...props(object())} />);
    const svg = getByTestId("dimension-annotation");
    expect(svg.getAttribute("width")).toBe(String(76 * 2));
    expect(svg.getAttribute("viewBox")).toBe("0 0 76 22");
  });

  it("shows the offset handle only while selected", () => {
    const idle = render(<DimensionAnnotation {...props(object())} />);
    expect(idle.queryByTestId("dimension-offset-handle")).toBeNull();
    idle.unmount();
    const selected = render(<DimensionAnnotation {...props(object(), { isSelected: true })} />);
    expect(selected.getByTestId("dimension-offset-handle")).toBeTruthy();
  });

  it("leaves the caption out when the style says none", () => {
    const current = object({ custom: { markup: { v: 1, kind: "length", caption: "none" } } });
    expect(render(<DimensionAnnotation {...props(current)} />).queryByTestId("dimension-caption")).toBeNull();
  });

  it("draws nothing for two coincident points", () => {
    const current = object({ linePoints: { start: { x: 5, y: 5 }, end: { x: 5, y: 5 } } });
    expect(render(<DimensionAnnotation {...props(current)} />).container.querySelector("svg")).toBeNull();
  });
});

describe("DIMENSION_RENDERER", () => {
  it("claims our Lengths and Lengths from other programs, and nothing else", () => {
    const own = object() as never;
    const foreign = object({ custom: undefined, intent: "LineDimension" }) as never;
    const plainLine = object({ custom: { markup: { v: 1, kind: "line" } } }) as never;
    const square = object({ type: PdfAnnotationSubtype.SQUARE }) as never;
    expect(DIMENSION_RENDERER.matches(own)).toBe(true);
    expect(DIMENSION_RENDERER.matches(foreign)).toBe(true);
    expect(DIMENSION_RENDERER.matches(plainLine)).toBe(false);
    expect(DIMENSION_RENDERER.matches(square)).toBe(false);
  });

  it("keeps the two vertex handles on the measured points", () => {
    const config = DIMENSION_RENDERER.vertexConfig!;
    const current = object() as never;
    expect(config.extractVertices(current)).toEqual([{ x: 0, y: 0 }, { x: 72, y: 0 }]);
    const moved = config.transformAnnotation(current, [{ x: 1, y: 2 }, { x: 3, y: 4 }]) as { linePoints: unknown };
    expect(moved.linePoints).toEqual({ start: { x: 1, y: 2 }, end: { x: 3, y: 4 } });
  });
});
