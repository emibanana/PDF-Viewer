import { describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";

import { TrackEditorAction } from "@editor/components/pageTracks/trackWorkspaceReducer";
import { usePageTracksShortcuts } from "@editor/components/pageTracks/hooks/usePageTracksShortcuts";

function setup(selected: string[]) {
  const dispatch = vi.fn<(action: TrackEditorAction) => void>();
  renderHook(() =>
    usePageTracksShortcuts({ selectedIds: new Set(selected), dispatch }),
  );
  return { dispatch };
}

const press = (
  key: string,
  init: KeyboardEventInit = {},
  target: EventTarget = document.body,
) => {
  const event = new KeyboardEvent("keydown", {
    key,
    bubbles: true,
    cancelable: true,
    ...init,
  });
  target.dispatchEvent(event);
  return event;
};

describe("usePageTracksShortcuts", () => {
  it("undoes with Ctrl+Z and redoes with Ctrl+Shift+Z or Ctrl+Y", () => {
    const { dispatch } = setup([]);
    press("z", { ctrlKey: true });
    press("Z", { metaKey: true, shiftKey: true });
    press("y", { ctrlKey: true });
    expect(dispatch.mock.calls.map(([action]) => action)).toEqual([
      { type: "undo" },
      { type: "redo" },
      { type: "redo" },
    ]);
  });

  it("deletes the selection with Delete or Backspace", () => {
    const { dispatch } = setup(["a2"]);
    press("Delete");
    press("Backspace");
    expect(dispatch).toHaveBeenCalledTimes(2);
    expect(dispatch).toHaveBeenLastCalledWith({
      type: "delete",
      pageIds: ["a2"],
    });
  });

  it("duplicates the selection with Ctrl+D", () => {
    const { dispatch } = setup(["a1", "a2"]);
    press("d", { ctrlKey: true });
    expect(dispatch).toHaveBeenCalledWith({
      type: "duplicate",
      pageIds: ["a1", "a2"],
    });
  });

  it("duplicates the selection with Meta+D", () => {
    const { dispatch } = setup(["a1", "a2"]);
    press("d", { metaKey: true });
    expect(dispatch).toHaveBeenCalledWith({
      type: "duplicate",
      pageIds: ["a1", "a2"],
    });
  });

  it("leaves Ctrl+D to the browser when nothing is selected", () => {
    const { dispatch } = setup([]);
    const event = press("d", { ctrlKey: true });
    expect(dispatch).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it("leaves keys typed into a field or a dialog alone", () => {
    const { dispatch } = setup(["a1"]);
    const input = document.createElement("input");
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    const button = document.createElement("button");
    dialog.append(button);
    document.body.append(input, dialog);

    press("Backspace", {}, input);
    press("z", { ctrlKey: true }, button);
    expect(dispatch).not.toHaveBeenCalled();

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    document.body.append(checkbox);
    press("Delete", {}, checkbox);
    expect(dispatch).toHaveBeenCalledWith({ type: "delete", pageIds: ["a1"] });

    input.remove();
    dialog.remove();
    checkbox.remove();
  });

  it("hands pasted images to the editor and ignores pasted text", () => {
    const onPasteImages = vi.fn<(files: File[]) => void>();
    renderHook(() =>
      usePageTracksShortcuts({
        selectedIds: new Set(),
        dispatch: vi.fn(),
        onPasteImages,
      }),
    );
    const paste = (files: File[], target: EventTarget = document.body) => {
      const event = new Event("paste", { bubbles: true, cancelable: true });
      Object.defineProperty(event, "clipboardData", { value: { files } });
      target.dispatchEvent(event);
      return event;
    };

    const text = paste([new File(["x"], "a.txt", { type: "text/plain" })]);
    expect(text.defaultPrevented).toBe(false);
    expect(onPasteImages).not.toHaveBeenCalled();

    const field = document.body.appendChild(document.createElement("input"));
    paste([new File(["x"], "image.png", { type: "image/png" })], field);
    field.remove();
    expect(onPasteImages).not.toHaveBeenCalled();

    const image = paste([new File(["x"], "image.png", { type: "image/png" })]);
    expect(image.defaultPrevented).toBe(true);
    expect(onPasteImages).toHaveBeenCalledOnce();
  });
});
