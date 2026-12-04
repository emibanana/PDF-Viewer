import { useEffect, type RefObject } from "react";
import type { HistoryAPI } from "@editor/components/viewer/viewerTypes";

/** What each text field held when it took focus, or when Enter last committed it. */
const baseline = new WeakMap<Element, string>();

function isTextField(
  target: Element,
): target is HTMLInputElement | HTMLTextAreaElement {
  if (target instanceof HTMLTextAreaElement) return true;
  if (!(target instanceof HTMLInputElement)) return false;
  return ![
    "checkbox",
    "radio",
    "range",
    "button",
    "submit",
    "color",
    "file",
  ].includes(target.type);
}

/**
 * Whether Ctrl+Z / Ctrl+Y in `target` mean the document's undo history. A text field that was
 * typed into keeps the browser's own undo for its text; a field nobody has changed since it took
 * focus, a button or the page itself passes the key on to the document, so the shortcut works
 * wherever the pointer or focus last was, the panels included. An open modal dialog keeps its
 * own keys.
 */
export function undoesDocument(target: EventTarget | null): boolean {
  if (document.querySelector('[role="dialog"][aria-modal="true"]'))
    return false;
  if (!(target instanceof Element)) return true;
  if (target instanceof HTMLElement && target.isContentEditable) return false;
  if (!isTextField(target)) return true;
  return target.value === (baseline.get(target) ?? target.value);
}

/**
 * Ctrl+Z undoes and Ctrl+Y or Ctrl+Shift+Z redoes the last annotation edit (creation, move,
 * resize, vertex edit, property change, deletion), from anywhere in the viewer. Does nothing
 * while `enabled` is false.
 */
export function useDocumentUndoShortcut(
  history: RefObject<HistoryAPI | null>,
  enabled: boolean,
): void {
  useEffect(() => {
    if (!enabled) return undefined;
    const remember = (event: FocusEvent) => {
      if (event.target instanceof Element && isTextField(event.target))
        baseline.set(event.target, event.target.value);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.altKey ||
        !(event.ctrlKey || event.metaKey)
      )
        return;
      if (
        event.key === "Enter" &&
        event.target instanceof Element &&
        isTextField(event.target)
      ) {
        baseline.set(event.target, event.target.value);
        return;
      }
      const key = event.key.toLowerCase();
      if (key !== "z" && key !== "y") return;
      if (!undoesDocument(event.target)) return;
      event.preventDefault();
      if (key === "y" || event.shiftKey) history.current?.redo?.();
      else history.current?.undo?.();
    };
    document.addEventListener("focusin", remember, true);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("focusin", remember, true);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [history, enabled]);
}
