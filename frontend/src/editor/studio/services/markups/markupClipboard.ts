import { useSyncExternalStore } from "react";
import { uuidV4 } from "@embedpdf/models";
import {
  createMarkup,
  exportMarkupContext,
  getCurrentPageIndex,
  getSelectedMarkups,
  deleteMarkups,
  setMarkupSelection,
} from "@editor/services/markups/markupController";

/** One copied markup: its object as JSON, and for a stamp its picture. */
interface ClipboardItem {
  annotation: Record<string, unknown>;
  picture?: string;
}

interface MarkupClipboard {
  /** Page the markups were copied from; pasting there offsets them so a copy does not hide its original. */
  pageIndex: number;
  items: ClipboardItem[];
  copiedAt: number;
}

const STORAGE_KEY = "markups.clipboard";
/** Page points a paste on the same page moves down and right, so the copy is visible beside the original. */
export const PASTE_OFFSET = 14;

let memory: MarkupClipboard | null = null;
let pastesSinceCopy = 0;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of [...listeners]) listener();
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && Object.getPrototypeOf(value) === Object.prototype;

/**
 * A copy of `value` with every position moved by `dx`, `dy`: rectangles (`origin` + `size`) and
 * bare points (an object of exactly `x` and `y`), wherever they sit. Sizes, widths and
 * other numbers are left alone.
 */
export function translateGeometry<T>(value: T, dx: number, dy: number): T {
  if (Array.isArray(value)) return value.map((entry) => translateGeometry(entry, dx, dy)) as T;
  if (!isPlainObject(value)) return value;
  const keys = Object.keys(value);
  if (keys.length === 2 && typeof value.x === "number" && typeof value.y === "number") {
    return { x: value.x + dx, y: value.y + dy } as T;
  }
  const result: Record<string, unknown> = {};
  for (const key of keys) {
    const entry = value[key];
    result[key] =
      key === "origin" && isPlainObject(entry) && typeof entry.x === "number" && typeof entry.y === "number"
        ? { ...entry, x: entry.x + dx, y: entry.y + dy }
        : translateGeometry(entry, dx, dy);
  }
  return result as T;
}

/**
 * Turns copied markups into new ones for `pageIndex`: fresh ids, moved by `dx`, `dy`, with the
 * links between them (a Cloud+ and its text box) pointing at the new ids. A link to a markup
 * that was not copied is dropped, since the copy has no such parent.
 */
export function prepareForPaste(
  items: readonly Record<string, unknown>[],
  pageIndex: number,
  dx: number,
  dy: number,
): Record<string, unknown>[] {
  const newIds = new Map<string, string>();
  for (const item of items) if (typeof item.id === "string") newIds.set(item.id, uuidV4());
  return items.map((item) => {
    const moved = translateGeometry(item, dx, dy);
    const parent = typeof moved.inReplyToId === "string" ? newIds.get(moved.inReplyToId) : undefined;
    const copy: Record<string, unknown> = { ...moved };
    delete copy.inReplyToId;
    delete copy.replyType;
    if (parent) {
      copy.inReplyToId = parent;
      copy.replyType = moved.replyType;
    }
    return { ...copy, id: newIds.get(item.id as string) ?? uuidV4(), pageIndex, created: new Date(), modified: undefined };
  });
}

function toBase64(buffer: ArrayBuffer): string {
  let text = "";
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

function fromBase64(text: string): ArrayBuffer {
  const bytes = Uint8Array.from(atob(text), (char) => char.charCodeAt(0));
  return bytes.buffer;
}

function freshDates(annotation: Record<string, unknown>): Record<string, unknown> {
  return { ...annotation, created: new Date(), modified: undefined };
}

function readStored(): MarkupClipboard | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as MarkupClipboard;
    return Array.isArray(parsed.items) && typeof parsed.pageIndex === "number" ? parsed : null;
  } catch {
    return null;
  }
}

/** The newest copy: this window's own, or one another window of the app stored since. */
function current(): MarkupClipboard | null {
  const stored = readStored();
  if (stored && (!memory || stored.copiedAt > memory.copiedAt)) memory = stored;
  return memory;
}

export function hasMarkupClipboard(): boolean {
  return current() !== null;
}

/** True while there is something to paste, here or copied in another window. */
export function useHasMarkupClipboard(): boolean {
  return useSyncExternalStore(subscribeMarkupClipboard, hasMarkupClipboard);
}

export function subscribeMarkupClipboard(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function remember(next: MarkupClipboard): void {
  memory = next;
  pastesSinceCopy = 0;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Too large or blocked: pasting still works inside this window.
  }
  notify();
}

/** Copies the selected markups. Returns how many were copied. */
export async function copySelectedMarkups(): Promise<number> {
  const selected = getSelectedMarkups();
  if (selected.length === 0) return 0;
  const items: ClipboardItem[] = [];
  for (const annotation of selected) {
    const ctx = await exportMarkupContext(annotation);
    const picture = ctx && "data" in ctx && ctx.data ? toBase64(ctx.data) : undefined;
    items.push({ annotation: JSON.parse(JSON.stringify(annotation)) as Record<string, unknown>, picture });
  }
  remember({ pageIndex: selected[0].pageIndex, items, copiedAt: Date.now() });
  return items.length;
}

/** Copies the selected markups and removes them. */
export async function cutSelectedMarkups(): Promise<number> {
  const selected = getSelectedMarkups();
  const copied = await copySelectedMarkups();
  if (copied > 0) deleteMarkups(selected.map((annotation) => ({ pageIndex: annotation.pageIndex, id: annotation.id })));
  return copied;
}

/**
 * Pastes the copied markups onto `pageIndex` (default: the page in view), in the same place on
 * the page they were copied from, or moved a little when that is the page they came from. They
 * can come from another page or another file. Returns the new ids.
 */
export function pasteMarkups(pageIndex: number = getCurrentPageIndex()): string[] {
  const clipboard = current();
  if (!clipboard) return [];
  const samePage = pageIndex === clipboard.pageIndex;
  const shift = samePage ? PASTE_OFFSET * ++pastesSinceCopy : 0;
  const prepared = prepareForPaste(
    clipboard.items.map((item) => freshDates(item.annotation)),
    pageIndex,
    shift,
    shift,
  );
  const created: string[] = [];
  prepared.forEach((annotation, index) => {
    const picture = clipboard.items[index].picture;
    const ctx = picture ? { data: fromBase64(picture), mimeType: "image/png" as const } : undefined;
    if (createMarkup(pageIndex, annotation, ctx)) created.push(annotation.id as string);
  });
  if (created.length > 0) setMarkupSelection(created);
  return created;
}
