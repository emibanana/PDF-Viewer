import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useDocumentUndoShortcut } from "@editor/components/viewer/useDocumentUndoShortcut";
import type { HistoryAPI } from "@editor/components/viewer/viewerTypes";

function setup(enabled = true) {
  const history = { undo: vi.fn(), redo: vi.fn() };
  renderHook(() =>
    useDocumentUndoShortcut(
      { current: history as unknown as HistoryAPI },
      enabled,
    ),
  );
  return history;
}

function press(
  target: Element | Document,
  key: string,
  init: KeyboardEventInit = {},
) {
  const event = new KeyboardEvent("keydown", {
    key,
    ctrlKey: true,
    bubbles: true,
    cancelable: true,
    ...init,
  });
  target.dispatchEvent(event);
  return event;
}

describe("useDocumentUndoShortcut", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("undoes on Ctrl+Z and redoes on Ctrl+Y and Ctrl+Shift+Z, wherever the key lands", () => {
    const history = setup();
    const panel = document.createElement("button");
    document.body.append(panel);

    const undo = press(panel, "z");
    press(panel, "y");
    press(document.body, "Z", { shiftKey: true });

    expect(undo.defaultPrevented).toBe(true);
    expect(history.undo).toHaveBeenCalledTimes(1);
    expect(history.redo).toHaveBeenCalledTimes(2);
  });

  it("leaves a text field that was typed into to the browser's own undo", () => {
    const history = setup();
    const input = document.createElement("input");
    document.body.append(input);
    input.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    input.value = "typed";

    const event = press(input, "z");

    expect(event.defaultPrevented).toBe(false);
    expect(history.undo).not.toHaveBeenCalled();
  });

  it("undoes the document from a field nobody has typed in, or whose edit Enter committed", () => {
    const history = setup();
    const input = document.createElement("input");
    document.body.append(input);
    input.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    press(input, "z");
    expect(history.undo).toHaveBeenCalledTimes(1);

    input.value = "12";
    press(input, "Enter");
    press(input, "z");
    expect(history.undo).toHaveBeenCalledTimes(2);
  });

  it("stays out of an open modal dialog and does nothing when disabled", () => {
    const history = setup();
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    document.body.append(dialog);
    expect(press(dialog, "z").defaultPrevented).toBe(false);
    expect(history.undo).not.toHaveBeenCalled();

    dialog.remove();
    const off = setup(false);
    press(document.body, "z");
    expect(off.undo).not.toHaveBeenCalled();
  });
});
