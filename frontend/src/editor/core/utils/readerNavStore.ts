import { useSyncExternalStore } from "react";

/** What the reader's left panel is showing, picked from the quick-nav rail. */
export type ReaderNavTab =
  | "files"
  | "bookmarks"
  | "pages"
  | "comments"
  | "attachments"
  | "measure"
  | "search";

interface ReaderNavState {
  open: boolean;
  tab: ReaderNavTab;
}

let state: ReaderNavState = { open: true, tab: "files" };
const listeners = new Set<() => void>();

function set(next: ReaderNavState) {
  if (next.open === state.open && next.tab === state.tab) return;
  state = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useReaderNav(): ReaderNavState {
  return useSyncExternalStore(subscribe, () => state);
}

/** A rail icon: switches to its tab, or retracts the panel if that tab is already showing. */
export function selectReaderNavTab(tab: ReaderNavTab) {
  if (state.open && state.tab === tab) set({ ...state, open: false });
  else set({ open: true, tab });
}

/** True while the panel is open on `tab`. */
export function isReaderNavTabShowing(tab: ReaderNavTab): boolean {
  return state.open && state.tab === tab;
}

/** Opens `tab` in the panel and leaves it open if it is already showing. */
export function showReaderNavTab(tab: ReaderNavTab) {
  set({ open: true, tab });
}

/** Dispatched on `window` to move focus into the search panel's input when it is already showing. */
export const REFOCUS_SEARCH_EVENT = "refocus-search-input";

/** Find in document: opens the Search tab, or refocuses its input when it is already showing. */
export function openReaderSearch() {
  if (state.open && state.tab === "search") {
    window.dispatchEvent(new CustomEvent(REFOCUS_SEARCH_EVENT));
  } else {
    set({ open: true, tab: "search" });
  }
}

export function setReaderNavOpen(open: boolean) {
  set({ ...state, open });
}
