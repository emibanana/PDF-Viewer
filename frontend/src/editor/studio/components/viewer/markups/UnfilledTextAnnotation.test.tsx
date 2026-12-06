// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PdfAnnotationSubtype } from "@embedpdf/models";
import type { AnnotationRendererProps } from "@embedpdf/plugin-annotation/react";
import { UNFILLED_TEXT_RENDERER, UnfilledTextAnnotation } from "./UnfilledTextAnnotation";
import { rememberUnfilledTextBoxes, resetUnfilledTextBoxesForTests } from "../../../services/markups/unfilledTextBoxes";

vi.mock("../../../services/markups/markupController", () => ({ updateMarkup: vi.fn() }));

const box = (extra: Record<string, unknown> = {}) => ({
  id: "typed",
  type: PdfAnnotationSubtype.FREETEXT,
  pageIndex: 0,
  rect: { origin: { x: 10, y: 10 }, size: { width: 100, height: 12 } },
  contents: "Hello",
  fontSize: 10,
  fontColor: "#000000",
  color: "#000000",
  backgroundColor: "#000000",
  opacity: 1,
  ...extra,
});

describe("UNFILLED_TEXT_RENDERER", () => {
  beforeEach(() => rememberUnfilledTextBoxes([["typed", "#000000"]]));
  afterEach(() => {
    cleanup();
    resetUnfilledTextBoxesForTests();
  });

  it("takes a box only while it has the colour the file gave it", () => {
    expect(UNFILLED_TEXT_RENDERER.matches(box() as never)).toBe(true);
    expect(UNFILLED_TEXT_RENDERER.matches(box({ color: "#ffff00", backgroundColor: "#ffff00" }) as never)).toBe(false);
    expect(UNFILLED_TEXT_RENDERER.matches(box({ id: "other" }) as never)).toBe(false);
  });

  it("draws the text without painting the colour behind it", () => {
    const props = { currentObject: box(), isSelected: false, isEditing: false, scale: 1, pageIndex: 0 } as unknown as AnnotationRendererProps;
    const { getByTestId } = render(<UnfilledTextAnnotation {...props} />);
    const text = getByTestId("unfilled-text-box").firstElementChild as HTMLElement;
    expect(text.textContent).toBe("Hello");
    expect(text.style.backgroundColor).toBe("");
  });
});
