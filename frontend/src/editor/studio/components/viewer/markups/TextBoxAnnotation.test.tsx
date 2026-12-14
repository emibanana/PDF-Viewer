// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PdfAnnotationSubtype, type PdfFreeTextAnnoObject } from "@embedpdf/models";
import type { AnnotationCapability } from "@embedpdf/plugin-annotation";
import type { AnnotationRendererProps } from "@embedpdf/plugin-annotation/react";
import { updateMarkup } from "../../../services/markups/markupController";
import { editNewTextBoxes, endTextEdit, startTextEdit } from "../../../services/markups/textEditStore";
import { CALLOUT_RENDERER, calloutVertices, TextBoxAnnotation } from "./TextBoxAnnotation";

vi.mock("../../../services/markups/markupController", () => ({ updateMarkup: vi.fn() }));

const box = {
  type: PdfAnnotationSubtype.FREETEXT,
  id: "box",
  pageIndex: 0,
  rect: { origin: { x: 0, y: 0 }, size: { width: 100, height: 20 } },
  contents: "Hob",
  fontSize: 12,
  fontColor: "#000000",
} as unknown as PdfFreeTextAnnoObject;

const renderBox = () =>
  render(
    <TextBoxAnnotation
      {...({ currentObject: box, isSelected: true, scale: 1, pageIndex: 0 } as unknown as AnnotationRendererProps)}
    />,
  );

afterEach(() => {
  cleanup();
  endTextEdit("box");
  vi.clearAllMocks();
});

it("stacks a callout in file order, under the markups drawn on it later", () => {
  expect(CALLOUT_RENDERER.zIndex).toBeUndefined();
});

describe("typing in a text box", () => {
  it("ends on a press anywhere outside it and keeps what was typed", () => {
    renderBox();
    act(() => startTextEdit("box"));
    const editor = screen.getByTestId("text-box-editor");
    editor.textContent = "Hob wall";
    fireEvent.input(editor);

    fireEvent.pointerDown(document.body);

    expect(screen.queryByTestId("text-box-editor")).toBeNull();
    expect(updateMarkup).toHaveBeenCalledWith(0, "box", { contents: "Hob wall" });
  });

  it("starts again after it has ended, and changes nothing when nothing was typed", () => {
    renderBox();
    act(() => startTextEdit("box"));
    fireEvent.keyDown(screen.getByTestId("text-box-editor"), { key: "Escape" });
    act(() => startTextEdit("box"));

    expect(screen.getByTestId("text-box-editor")).toBeTruthy();
    fireEvent.pointerDown(document.body);
    expect(updateMarkup).not.toHaveBeenCalled();
  });

  it("starts in a box a text tool has just drawn, not in a pasted one", () => {
    let listener: (event: unknown) => void = () => {};
    let tool: unknown = null;
    editNewTextBoxes({
      onAnnotationEvent: (next: (event: unknown) => void) => {
        listener = next;
        return () => {};
      },
      getActiveTool: () => tool,
    } as unknown as AnnotationCapability);
    renderBox();
    const created = { type: "create", committed: false, annotation: box };

    act(() => listener(created));
    expect(screen.queryByTestId("text-box-editor")).toBeNull();

    tool = { id: "text", defaults: { type: PdfAnnotationSubtype.FREETEXT } };
    act(() => listener(created));
    expect(screen.getByTestId("text-box-editor")).toBeTruthy();
  });
});

describe("a callout's corner handles", () => {
  const callout = {
    ...box,
    intent: "FreeTextCallout",
    rect: { origin: { x: 0, y: 0 }, size: { width: 140, height: 60 } },
    rectangleDifferences: { left: 40, top: 0, right: 0, bottom: 0 },
    calloutLine: [
      { x: 0, y: 60 },
      { x: 20, y: 30 },
      { x: 40, y: 30 },
    ],
    strokeWidth: 1,
  } as unknown as PdfFreeTextAnnoObject;

  it("moves the two edges that meet at the dragged corner", () => {
    const vertices = calloutVertices.extractVertices(callout);
    expect(vertices).toHaveLength(6);

    // The top right corner.
    vertices[3] = { x: 160, y: -10 };
    const next = calloutVertices.extractVertices({ ...callout, ...calloutVertices.transformAnnotation(callout, vertices) });

    expect(next[2]).toEqual({ x: 40, y: -10 });
    expect(next[4]).toEqual({ x: 160, y: 60 });
  });
});
