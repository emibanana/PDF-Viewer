// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PdfAnnotationSubtype } from "@embedpdf/models";
import type { AnnotationRendererProps } from "@embedpdf/plugin-annotation/react";
import { FLAT_CALLOUT_RENDERER, FlatCalloutAnnotation } from "./FlatCalloutAnnotation";
import { rememberCalloutShapes, resetCalloutShapesForTests, type CalloutShape } from "../../../services/markups/calloutShapes";
import { updateMarkup } from "../../../services/markups/markupController";

vi.mock("../../../services/markups/markupController", () => ({ updateMarkup: vi.fn() }));

const shape: CalloutShape = {
  items: [
    { kind: "path", d: "M 77 289 L 77 148 L 111 148 L 111 289 Z", fill: "#ffffff", stroke: "#00bf00", width: 1.2 },
    { kind: "text", text: "N22 UNDER SLAB", size: 7.5, font: "Helv", fill: "#000000", matrix: [0, -1, 1, 0, 88, 226] },
    { kind: "text", text: "REMOVE 150", size: 7.5, font: "Helv", fill: "#000000", matrix: [0, -1, 1, 0, 97.7, 226] },
  ],
  leader: [
    { x: 3, y: 3 },
    { x: 77, y: 151 },
  ],
  contents: "N22 UNDER SLAB\r\nREMOVE 150",
  fonts: { Helv: { family: "Helvetica, Arial, sans-serif", bold: true, italic: false } },
};

const object = (extra: Record<string, unknown> = {}) => ({
  id: "callout-1",
  type: PdfAnnotationSubtype.FREETEXT,
  pageIndex: 0,
  rect: { origin: { x: 253, y: 57 }, size: { width: 114, height: 292 } },
  calloutLine: [
    { x: 256, y: 60 },
    { x: 330, y: 208 },
  ],
  contents: "N22 UNDER SLAB\r\nREMOVE 150",
  opacity: 1,
  ...extra,
});

const props = (extra: Record<string, unknown> = {}, onClick?: unknown): AnnotationRendererProps =>
  ({ currentObject: object(extra), isSelected: false, scale: 2, pageIndex: 0, onClick }) as unknown as AnnotationRendererProps;

afterEach(() => {
  cleanup();
  resetCalloutShapesForTests();
  vi.mocked(updateMarkup).mockClear();
});

describe("FlatCalloutAnnotation", () => {
  it("draws the file's own box and text, the text in its own font and direction", () => {
    rememberCalloutShapes([["callout-1", shape]]);
    const { container } = render(<FlatCalloutAnnotation {...props()} />);
    const svg = container.querySelector("svg")!;
    expect(svg.getAttribute("viewBox")).toBe("0 0 114 292");
    expect(svg.getAttribute("width")).toBe("228");
    const box = [...container.querySelectorAll("path")].find((path) => path.getAttribute("fill") === "#ffffff");
    expect(box?.getAttribute("d")).toBe("M 77 289 L 77 148 L 111 148 L 111 289 Z");
    const [first, second] = [...container.querySelectorAll("text")];
    expect(first.textContent).toBe("N22 UNDER SLAB");
    expect(first.getAttribute("transform")).toBe("matrix(0 -1 -1 0 88 226)");
    expect(first.getAttribute("font-weight")).toBe("700");
    expect(first.getAttribute("font-size")).toBe("7.5");
    expect(second.textContent).toBe("REMOVE 150");
  });

  it("keeps the file's lines while the text is as it was read, however /Contents wraps", () => {
    rememberCalloutShapes([["callout-1", { ...shape, contents: "N22 UNDER SLAB REMOVE 150" }]]);
    const { container } = render(<FlatCalloutAnnotation {...props({ contents: "N22 UNDER SLAB REMOVE 150" })} />);
    expect([...container.querySelectorAll("text")].map((node) => node.textContent)).toEqual(["N22 UNDER SLAB", "REMOVE 150"]);
  });

  it("lays out edited text from the first line, one line pitch after another", () => {
    rememberCalloutShapes([["callout-1", shape]]);
    const { container } = render(<FlatCalloutAnnotation {...props({ contents: "A\nB\nC" })} />);
    const runs = [...container.querySelectorAll("text")];
    expect(runs.map((node) => node.textContent)).toEqual(["A", "B", "C"]);
    expect(runs.map((node) => node.getAttribute("transform"))).toEqual([
      "matrix(0 -1 -1 0 88 226)",
      "matrix(0 -1 -1 0 97.7 226)",
      "matrix(0 -1 -1 0 107.4 226)",
    ]);
  });

  it("draws a leader, an arrowhead and a sized box when the file's appearance could not be read", () => {
    const { container } = render(<FlatCalloutAnnotation {...props({ contents: "Hello", fontSize: 10 })} />);
    const paths = [...container.querySelectorAll("path")].map((path) => path.getAttribute("fill"));
    expect(paths).toContain("#ffffff");
    expect(container.querySelector("text")?.textContent).toBe("Hello");
    // the leader's far end is the box corner, relative to the rectangle
    expect(container.innerHTML).toContain("M 77 151");
  });

  it("is picked by click only while unselected, and not at all without a click handler", () => {
    rememberCalloutShapes([["callout-1", shape]]);
    const onClick = vi.fn();
    const pointerEventsOf = (extra: AnnotationRendererProps) => {
      const { container } = render(<FlatCalloutAnnotation {...extra} />);
      const group = container.querySelector("g") as SVGGElement;
      cleanup();
      return group.style.pointerEvents.toLowerCase();
    };
    expect(pointerEventsOf(props({}, onClick))).toBe("visiblepainted");
    expect(pointerEventsOf({ ...props({}, onClick), isSelected: true })).toBe("none");
    expect(pointerEventsOf(props())).toBe("none");
  });
});

describe("FlatCalloutAnnotation editing", () => {
  const editing = (extra: Record<string, unknown> = {}) => ({ ...props(extra), isEditing: true }) as AnnotationRendererProps;

  it("swaps the drawn text for a text box laid over the file's own box, turned as the text is", () => {
    rememberCalloutShapes([["callout-1", shape]]);
    const { container } = render(<FlatCalloutAnnotation {...editing()} />);
    const editor = container.querySelector('[data-testid="flat-callout-editor"]') as HTMLElement;
    expect(editor.textContent).toBe("N22 UNDER SLAB\r\nREMOVE 150");
    expect(container.querySelectorAll("text")).toHaveLength(0);
    const frame = container.querySelector("foreignObject")!;
    expect(frame.getAttribute("transform")).toBe("matrix(0 -1 -1 0 88 226)");
    expect(Number(frame.getAttribute("width"))).toBeGreaterThan(0);
    expect(Number(frame.getAttribute("height"))).toBeGreaterThan(0);
  });

  it("commits the typed text when the box loses focus, and only if it changed", () => {
    rememberCalloutShapes([["callout-1", shape]]);
    const { container } = render(<FlatCalloutAnnotation {...editing()} />);
    const editor = container.querySelector('[data-testid="flat-callout-editor"]') as HTMLElement;
    fireEvent.blur(editor);
    expect(updateMarkup).not.toHaveBeenCalled();
    Object.defineProperty(editor, "innerText", { value: "new"+String.fromCharCode(160)+"text", configurable: true });
    fireEvent.blur(editor);
    expect(updateMarkup).toHaveBeenCalledWith(0, "callout-1", { contents: "new text" });
  });

  it("starts editing on a double click and does not drag while editing", () => {
    const setEditingId = vi.fn();
    FLAT_CALLOUT_RENDERER.onDoubleClick?.("callout-1", setEditingId);
    expect(setEditingId).toHaveBeenCalledWith("callout-1");
    expect(FLAT_CALLOUT_RENDERER.isDraggable?.(true, { isEditing: true })).toBe(false);
    expect(FLAT_CALLOUT_RENDERER.isDraggable?.(true, { isEditing: false })).toBe(true);
  });
});

describe("FLAT_CALLOUT_RENDERER", () => {
  it("takes callouts with a leader and no differences, and nothing else", () => {
    const matches = (annotation: unknown) => FLAT_CALLOUT_RENDERER.matches?.(annotation as never) ?? false;
    expect(matches(object())).toBe(true);
    expect(matches(object({ rectangleDifferences: { left: 4, top: 4, right: 4, bottom: 4 } }))).toBe(false);
    expect(matches(object({ calloutLine: undefined }))).toBe(false);
    expect(matches(object({ type: PdfAnnotationSubtype.SQUARE }))).toBe(false);
    expect(FLAT_CALLOUT_RENDERER.useAppearanceStream).toBe(false);
  });
});
