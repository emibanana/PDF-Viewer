import "@editor/ui/Dropdown.css";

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

const MENU_Z_INDEX = 10002;

function textField(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  const field = target.closest<HTMLElement>(
    'input, textarea, [contenteditable]:not([contenteditable="false"])',
  );
  return field && takesText(field) ? field : null;
}

function selectedText(field: HTMLElement): string {
  if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) {
    return (field.value ?? "").slice(
      field.selectionStart ?? 0,
      field.selectionEnd ?? 0,
    );
  }
  return window.getSelection()?.toString() ?? "";
}

function isReadOnly(field: HTMLElement): boolean {
  return (
    (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) &&
    (field.readOnly || field.disabled)
  );
}

let closeMenu: (() => void) | null = null;

export interface ContextMenuItem {
  label: string;
  enabled?: boolean;
  run: () => void | Promise<void>;
}

/** Shows the app's own right-click menu at a point, closing any other one first. */
export function showContextMenu(items: ContextMenuItem[], x: number, y: number): void {
  closeMenu?.();
  const menu = document.createElement("div");
  menu.className = "sui-dd__menu";
  menu.setAttribute("role", "menu");
  Object.assign(menu.style, {
    position: "fixed",
    left: `${x}px`,
    top: `${y}px`,
    zIndex: String(MENU_Z_INDEX),
    minWidth: "9rem",
  });
  for (const { label, enabled = true, run } of items) {
    const item = document.createElement("button");
    item.type = "button";
    item.className = `sui-dd__item${enabled ? "" : " is-disabled"}`;
    item.setAttribute("role", "menuitem");
    item.textContent = label;
    item.disabled = !enabled;
    // Keep the focus and selection of whatever was right-clicked: pressing a button would move them.
    item.addEventListener("mousedown", (event) => event.preventDefault());
    item.addEventListener("click", () => {
      close();
      void run();
    });
    menu.append(item);
  }
  document.body.append(menu);
  const box = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(0, Math.min(x, window.innerWidth - box.width - 4))}px`;
  menu.style.top = `${Math.max(0, Math.min(y, window.innerHeight - box.height - 4))}px`;

  const dismiss = (event: Event) => {
    if (!(event.target instanceof Node) || !menu.contains(event.target)) close();
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Escape") close();
  };
  function close() {
    menu.remove();
    window.removeEventListener("pointerdown", dismiss, true);
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("blur", close);
    window.removeEventListener("resize", close);
    closeMenu = null;
  }
  window.addEventListener("pointerdown", dismiss, true);
  window.addEventListener("keydown", onKey, true);
  window.addEventListener("blur", close);
  window.addEventListener("resize", close);
  closeMenu = close;
}

/** Cut / Copy / Paste / Select all for a text field, in place of the webview's own menu. */
function showTextMenu(field: HTMLElement, x: number, y: number): void {
  field.focus();
  const hasSelection = selectedText(field).length > 0;
  const readOnly = isReadOnly(field);
  showContextMenu(
    [
      { label: "Cut", enabled: hasSelection && !readOnly, run: () => void document.execCommand("cut") },
      { label: "Copy", enabled: hasSelection, run: () => void document.execCommand("copy") },
      {
        label: "Paste",
        enabled: !readOnly,
        run: async () => {
          const text = await navigator.clipboard.readText().catch(() => "");
          field.focus();
          if (text) document.execCommand("insertText", false, text);
        },
      },
      {
        label: "Select all",
        run: () => {
          if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) field.select();
          else document.execCommand("selectAll");
        },
      },
    ],
    x,
    y,
  );
}

/**
 * Hides the webview's own right-click menu (Back, Reload, Save as...) everywhere. Text fields
 * get the app's own Cut / Copy / Paste / Select all menu instead, so pasting by mouse still
 * works. The app's own `contextmenu` handlers still run. Returns the cleanup.
 */
export function suppressWebviewMenu(): () => void {
  const onContextMenu = (event: MouseEvent) => {
    event.preventDefault();
    const field = textField(event.target);
    if (field) showTextMenu(field, event.clientX, event.clientY);
    else closeMenu?.();
  };
  // Capture, so a component that stops propagation cannot bring the menu back.
  window.addEventListener("contextmenu", onContextMenu, true);
  return () => {
    closeMenu?.();
    window.removeEventListener("contextmenu", onContextMenu, true);
  };
}
