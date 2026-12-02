import { useSyncExternalStore } from "react";

export type CustomColumnType = "text" | "number" | "choice";

/**
 * A column the user added to the Markups List. Its values live on each annotation (see
 * `withMarkupField`), keyed by `id`, so renaming a column keeps them and they travel with the file.
 */
export interface CustomColumn {
  /** Always starts with `custom:`, so it can never collide with a built-in column id. */
  id: `custom:${string}`;
  name: string;
  type: CustomColumnType;
  /** Choice columns only: the values the cell offers. */
  choices?: string[];
}

const STORAGE_KEY = "markups.list.customColumns";
const MAX_COLUMNS = 40;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function isCustomColumnId(value: unknown): value is CustomColumn["id"] {
  return typeof value === "string" && value.startsWith("custom:") && value.length > "custom:".length;
}

/** Column definitions from whatever was stored; anything unusable is dropped. */
export function sanitizeCustomColumns(raw: unknown): CustomColumn[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const columns: CustomColumn[] = [];
  for (const entry of raw) {
    if (!isRecord(entry) || !isCustomColumnId(entry.id) || seen.has(entry.id)) continue;
    const name = typeof entry.name === "string" ? entry.name.trim() : "";
    if (!name) continue;
    const type: CustomColumnType = entry.type === "number" || entry.type === "choice" ? entry.type : "text";
    const column: CustomColumn = { id: entry.id, name, type };
    if (type === "choice") {
      column.choices = Array.isArray(entry.choices)
        ? [...new Set(entry.choices.filter((choice): choice is string => typeof choice === "string" && choice.trim() !== ""))]
        : [];
    }
    seen.add(entry.id);
    columns.push(column);
    if (columns.length >= MAX_COLUMNS) break;
  }
  return columns;
}

function load(): CustomColumn[] {
  try {
    const raw = typeof localStorage === "undefined" ? null : localStorage.getItem(STORAGE_KEY);
    return sanitizeCustomColumns(raw ? (JSON.parse(raw) as unknown) : null);
  } catch {
    return [];
  }
}

let columns: CustomColumn[] = load();
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of [...listeners]) listener();
}

function save(next: CustomColumn[]): void {
  columns = next;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Storage can be full or blocked; the columns then last for this session only.
  }
  notify();
}

// The pop-out Markups List is another window of the same origin; this keeps both on one set of columns.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key !== STORAGE_KEY) return;
    columns = load();
    notify();
  });
}

export function getCustomColumns(): readonly CustomColumn[] {
  return columns;
}

export function subscribeCustomColumns(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useCustomColumns(): readonly CustomColumn[] {
  return useSyncExternalStore(subscribeCustomColumns, getCustomColumns);
}

export function addCustomColumn(name: string, type: CustomColumnType, choices: string[] = []): CustomColumn | null {
  const trimmed = name.trim();
  if (!trimmed || columns.length >= MAX_COLUMNS) return null;
  const id = `custom:${crypto.randomUUID().slice(0, 8)}` as const;
  const column: CustomColumn = { id, name: trimmed, type };
  if (type === "choice") column.choices = [...new Set(choices.map((choice) => choice.trim()).filter(Boolean))];
  save([...columns, column]);
  return column;
}

export function updateCustomColumn(id: string, patch: Partial<Omit<CustomColumn, "id">>): void {
  save(sanitizeCustomColumns(columns.map((column) => (column.id === id ? { ...column, ...patch } : column))));
}

/** Removes the definition only; values already written to annotations stay in the file. */
export function removeCustomColumn(id: string): void {
  save(columns.filter((column) => column.id !== id));
}

export function resetCustomColumnsForTests(next: CustomColumn[] = []): void {
  columns = next;
  listeners.clear();
}
