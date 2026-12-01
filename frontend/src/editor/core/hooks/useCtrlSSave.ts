import { useEffect, useRef } from "react";

/**
 * Ctrl+S runs the same Save as the toolbar's Save button, and Ctrl+Shift+S its Save as, from
 * every view and tool, so a file opened from disk is written back in place after the open
 * editor commits its edits.
 */
export function useCtrlSSave(
  save: () => Promise<void>,
  enabled: boolean,
  saveAs?: () => Promise<void>,
) {
  const latest = useRef({ save, saveAs, enabled });
  latest.current = { save, saveAs, enabled };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      if (event.key.toLowerCase() !== "s") return;
      const { enabled: canSave } = latest.current;
      event.preventDefault();
      if (event.repeat || !canSave) return;
      const run = event.shiftKey && latest.current.saveAs ? "saveAs" : "save";
      // A text box still being typed in commits on blur, which clicking the toolbar's Save
      // button does for free; do it here so the typed text is part of what is saved.
      const active = document.activeElement;
      if (active instanceof HTMLElement && active !== document.body) active.blur();
      window.setTimeout(() => void latest.current[run]?.(), 500);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
