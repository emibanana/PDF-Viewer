import { useSyncExternalStore } from "react";
import type { SearchOptions } from "@editor/services/search/searchQuery";
import { runSearch, type SearchHit, type SearchSource, type SourceResult } from "@editor/services/search/searchRunner";

export type SearchScope = "file" | "open" | "folder";
export type SearchStatus = "idle" | "searching" | "done" | "empty" | "invalid";

export interface SearchState {
  query: string;
  options: SearchOptions;
  scope: SearchScope;
  status: SearchStatus;
  results: SourceResult[];
  /** Hit ids ticked for a bulk action. */
  checked: ReadonlySet<string>;
  /** Source keys whose subtree is folded. */
  collapsed: ReadonlySet<string>;
  /** The hit the viewer last jumped to. */
  activeHitId: string | null;
}

const NO_IDS: ReadonlySet<string> = new Set();

const INITIAL: SearchState = {
  query: "",
  options: { mode: "text", matchCase: false, wholeWord: false },
  scope: "file",
  status: "idle",
  results: [],
  checked: NO_IDS,
  collapsed: NO_IDS,
  activeHitId: null,
};

let state: SearchState = INITIAL;
let running: AbortController | null = null;
const listeners = new Set<() => void>();

function set(patch: Partial<SearchState>) {
  state = { ...state, ...patch };
  for (const listener of [...listeners]) listener();
}

export function useSearchState<T>(select: (current: SearchState) => T): T {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => select(state),
  );
}

export function getSearchState(): SearchState {
  return state;
}

export function setSearchQuery(query: string) {
  set({ query });
}

export function setSearchOptions(patch: Partial<SearchOptions>) {
  set({ options: { ...state.options, ...patch } });
}

export function setSearchScope(scope: SearchScope) {
  set({ scope });
}

export function cancelSearch() {
  running?.abort();
  running = null;
  if (state.status === "searching") set({ status: "done" });
}

export function clearSearch() {
  cancelSearch();
  set({ status: "idle", results: [], checked: NO_IDS, activeHitId: null });
}

/** Starts a search over `sources`, replacing the previous results; a run still going is cancelled. */
export async function startSearch(sources: SearchSource[]): Promise<void> {
  cancelSearch();
  const controller = new AbortController();
  running = controller;
  set({ status: "searching", results: [], checked: NO_IDS, collapsed: NO_IDS, activeHitId: null });
  const outcome = await runSearch(sources, state.query, state.options, controller.signal, (result) => {
    if (running !== controller) return;
    set({ results: [...state.results, result] });
  });
  if (running !== controller) return;
  running = null;
  if (!outcome.ok) set({ status: outcome.error === "empty" ? "empty" : "invalid" });
  else set({ status: "done" });
}

export function toggleHitChecked(id: string) {
  const next = new Set(state.checked);
  if (!next.delete(id)) next.add(id);
  set({ checked: next });
}

export function setHitsChecked(ids: string[], checked: boolean) {
  const next = new Set(state.checked);
  for (const id of ids) {
    if (checked) next.add(id);
    else next.delete(id);
  }
  set({ checked: next });
}

export function toggleSourceCollapsed(key: string) {
  const next = new Set(state.collapsed);
  if (!next.delete(key)) next.add(key);
  set({ collapsed: next });
}

export function setActiveHit(id: string | null) {
  set({ activeHitId: id });
}

export function allHits(results: SourceResult[]): SearchHit[] {
  return results.flatMap((result) => result.hits);
}
