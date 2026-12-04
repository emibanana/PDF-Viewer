import { describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";

const useAnnotation = vi.fn(() => ({
  state: { byUid: {}, pages: {} },
  provides: null,
}));
vi.mock("@embedpdf/plugin-annotation/react", () => ({ useAnnotation }));
vi.mock("@editor/components/viewer/useActiveDocumentId", () => ({
  useActiveDocumentId: () => "doc",
}));
vi.mock("@editor/contexts/ViewerContext", () => ({
  useViewer: () => ({ scrollActions: {}, requestCommentFocus: vi.fn() }),
}));
vi.mock("@editor/components/viewer/useAnnotationMenuHandlers", () => ({
  useAnnotationMenuHandlers: () => ({ annotationId: "a" }),
}));
vi.mock("@editor/components/viewer/AnnotationTypeButtons", () => ({
  AnnotationTypeButtons: () => null,
}));

const { AnnotationSelectionMenu } =
  await import("@editor/components/viewer/AnnotationSelectionMenu");

const context = {
  type: "annotation" as const,
  annotation: { object: { id: "a", type: 5, pageIndex: 0 } } as never,
  pageIndex: 0,
};

describe("AnnotationSelectionMenu", () => {
  it("does no work for an annotation that is not selected", () => {
    const onAnchor = vi.fn();
    const { container } = render(
      <AnnotationSelectionMenu
        context={context}
        selected={false}
        onAnchor={onAnchor}
      />,
    );
    expect(container.innerHTML).toBe("");
    expect(useAnnotation).not.toHaveBeenCalled();
    expect(onAnchor).not.toHaveBeenCalled();
  });

  it("clears the undo anchor when the annotation is deselected", () => {
    const onAnchor = vi.fn();
    const view = render(
      <AnnotationSelectionMenu
        context={context}
        selected
        onAnchor={onAnchor}
      />,
    );
    expect(useAnnotation).toHaveBeenCalled();
    onAnchor.mockClear();
    view.rerender(
      <AnnotationSelectionMenu
        context={context}
        selected={false}
        onAnchor={onAnchor}
      />,
    );
    expect(onAnchor).toHaveBeenCalledWith(null);
  });
});
