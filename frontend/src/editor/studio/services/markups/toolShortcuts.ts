/**
 * Single-key tool shortcuts, Revu style: a bare letter arms a markup tool, Shift plus a letter
 * arms a measurement tool. The tool stays armed until Esc (or V), so repeated markups need no
 * trip to a toolbar. Keys never fire while a field, editor or button owns the keyboard, nor
 * with Ctrl, Alt or the Windows key held, which leaves every existing Ctrl and Ctrl+Alt binding alone.
 */
export interface ToolShortcut {
  /** Lower-case letter; `shift` says whether Shift must be held with it. */
  key: string;
  shift: boolean;
  /** An annotation plugin tool id, or "select" to disarm. */
  toolId: string;
  /** Translation key and English fallback of the tool name, for the shortcut list. */
  label: readonly [key: string, fallback: string];
}

export const TOOL_SHORTCUTS: readonly ToolShortcut[] = [
  { key: "v", shift: false, toolId: "select", label: ["markups.shortcuts.select", "Select"] },
  { key: "h", shift: false, toolId: "highlight", label: ["markups.shortcuts.highlight", "Highlight"] },
  { key: "u", shift: false, toolId: "underline", label: ["markups.shortcuts.underline", "Underline"] },
  { key: "k", shift: false, toolId: "strikeout", label: ["markups.shortcuts.strikeout", "Strikeout"] },
  { key: "p", shift: false, toolId: "ink", label: ["markups.shortcuts.pen", "Pen"] },
  { key: "i", shift: false, toolId: "inkHighlighter", label: ["markups.shortcuts.highlighterPen", "Highlighter pen"] },
  { key: "t", shift: false, toolId: "text", label: ["markups.shortcuts.textBox", "Text box"] },
  { key: "q", shift: false, toolId: "callout", label: ["markups.shortcuts.callout", "Callout"] },
  { key: "n", shift: false, toolId: "note", label: ["markups.shortcuts.note", "Note"] },
  { key: "r", shift: false, toolId: "square", label: ["markups.shortcuts.rectangle", "Rectangle"] },
  { key: "e", shift: false, toolId: "circle", label: ["markups.shortcuts.ellipse", "Ellipse"] },
  { key: "l", shift: false, toolId: "line", label: ["markups.shortcuts.line", "Line"] },
  { key: "a", shift: false, toolId: "lineArrow", label: ["markups.shortcuts.arrow", "Arrow"] },
  { key: "y", shift: false, toolId: "polyline", label: ["markups.shortcuts.polyline", "Polyline"] },
  { key: "g", shift: false, toolId: "polygon", label: ["markups.shortcuts.polygon", "Polygon"] },
  { key: "c", shift: false, toolId: "cloudRectangle", label: ["markups.shortcuts.cloud", "Cloud"] },
  { key: "c", shift: true, toolId: "cloudPlus", label: ["markups.shortcuts.cloudPlus", "Cloud+"] },
  { key: "l", shift: true, toolId: "measureLength", label: ["markups.tools.length", "Length"] },
  { key: "d", shift: true, toolId: "measureLine", label: ["markups.tools.line", "Line"] },
  { key: "p", shift: true, toolId: "measurePolylength", label: ["markups.tools.polylength", "Polylength"] },
  { key: "r", shift: true, toolId: "measureArc", label: ["markups.tools.arc", "Arc"] },
  { key: "a", shift: true, toolId: "measureArea", label: ["markups.tools.area", "Area"] },
  { key: "w", shift: true, toolId: "measureWall", label: ["markups.tools.wall", "Wall"] },
  { key: "v", shift: true, toolId: "measureVolume", label: ["markups.tools.volume", "Volume"] },
  { key: "g", shift: true, toolId: "measureAngle", label: ["markups.tools.angle", "Angle"] },
  { key: "n", shift: true, toolId: "measureCount", label: ["markups.tools.count", "Count"] },
];

/** The key that toggles tool lock (Shift+K with the letters above). */
export const TOOL_LOCK_SHORTCUT = { key: "k", shift: true } as const;

export interface ShortcutKey {
  key: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  repeat?: boolean;
  target: EventTarget | null;
}

/** True when a field, editor, button or menu has the keyboard, so a letter belongs to it. */
export function ownsLetters(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (/^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(target.tagName)) return true;
  return !!target.closest('[role="menu"],[role="listbox"],[role="dialog"],[role="combobox"],[role="textbox"]');
}

function letterOf(event: ShortcutKey): string | null {
  if (event.ctrlKey || event.altKey || event.metaKey || event.repeat) return null;
  if (ownsLetters(event.target)) return null;
  const key = event.key.toLowerCase();
  return /^[a-z]$/.test(key) ? key : null;
}

/** The shortcut a key press means, or null when it is not one (or something else owns the key). */
export function shortcutFor(event: ShortcutKey): ToolShortcut | null {
  const letter = letterOf(event);
  if (!letter) return null;
  return TOOL_SHORTCUTS.find((shortcut) => shortcut.key === letter && shortcut.shift === event.shiftKey) ?? null;
}

export function isToolLockKey(event: ShortcutKey): boolean {
  return letterOf(event) === TOOL_LOCK_SHORTCUT.key && event.shiftKey === TOOL_LOCK_SHORTCUT.shift;
}

/** `Shift+L`-style text of a shortcut for tooltips and the shortcut list. */
export function shortcutText(shortcut: Pick<ToolShortcut, "key" | "shift">): string {
  return `${shortcut.shift ? "Shift+" : ""}${shortcut.key.toUpperCase()}`;
}

export function shortcutForTool(toolId: string): ToolShortcut | undefined {
  return TOOL_SHORTCUTS.find((shortcut) => shortcut.toolId === toolId);
}
