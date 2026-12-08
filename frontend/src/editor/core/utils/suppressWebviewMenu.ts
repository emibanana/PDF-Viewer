const TEXT_INPUT_TYPES = new Set([
  "email",
  "number",
  "password",
  "search",
  "tel",
  "text",
  "url",
]);

function takesText(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  const field = target.closest(
    'input, textarea, [contenteditable]:not([contenteditable="false"])',
  );
  if (field instanceof HTMLInputElement) {
    return TEXT_INPUT_TYPES.has(field.type);
  }
  return field !== null;
}

/**
 * Hides the webview's own right-click menu (Back, Reload, Save as...) everywhere but in text
 * fields, where it is the way to paste and to fix spelling. The app's own `contextmenu`
 * handlers still run. Returns the cleanup.
 */
export function suppressWebviewMenu(): () => void {
  const suppress = (event: Event) => {
    if (!takesText(event.target)) event.preventDefault();
  };
  // Capture, so a component that stops propagation cannot bring the menu back.
  window.addEventListener("contextmenu", suppress, true);
  return () => window.removeEventListener("contextmenu", suppress, true);
}
