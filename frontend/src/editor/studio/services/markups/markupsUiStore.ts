import { useSyncExternalStore } from "react";
import {
  isCountSymbol,
  type CountSymbol,
} from "@editor/services/markups/markupModel";
import {
  DEFAULT_SNAP_MODES,
  type SnapKind,
  type SnapModes,
} from "@editor/services/markups/snapGeometry";

export const BOTTOM_DOCK_MIN_HEIGHT = 140;
export const BOTTOM_DOCK_MAX_HEIGHT = 720;

export interface MarkupsUiState {
  bottomDockOpen: boolean;
  /** Goes up each time the Markups List is asked to show the selected markup. */
  listReveals: number;
  /**
   * Value pills drawn on measurement markups; on unless the user turns them off. Persisted as
   * `measureLabels`: the earlier `showMeasureLabels` stored the old default (off), which would
   * keep hiding them.
   */
  measureLabels: boolean;
  /** Pixels; applies while the bottom dock is open. */
  bottomDockHeight: number;
  /** The annotation id the viewer has selected, with the page it is on. */
  selectedAnnotationId: string | null;
  selectedPageIndex: number | null;
  /** The measurement tool currently drawing, or any other armed annotation tool id. */
  armedToolId: string | null;
  /** Measuring and calibrating pull points onto the page's own lines. */
  snapEnabled: boolean;
  snapModes: SnapModes;
  /** Every markup tool stays armed after drawing until Esc, not only the measurement tools. */
  toolLock: boolean;
  /** The symbol the Count tool drops. */
  countSymbol: CountSymbol;
}

const STORAGE_KEY = "markups.ui";
const PERSISTED_KEYS = [
  "bottomDockOpen",
  "bottomDockHeight",
  "measureLabels",
  "snapEnabled",
  "snapModes",
  "toolLock",
  "countSymbol",
] as const;
const SNAP_KINDS: readonly SnapKind[] = [
  "endpoint",
  "intersection",
  "midpoint",
  "centre",
  "nearest",
];

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

function loadPersisted(): Partial<MarkupsUiState> {
  try {
    const raw =
      typeof localStorage === "undefined"
        ? null
        : localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return {};
    const source = parsed as Record<string, unknown>;
    const result: Partial<MarkupsUiState> = {};
    if (typeof source.bottomDockOpen === "boolean")
      result.bottomDockOpen = source.bottomDockOpen;
    if (typeof source.measureLabels === "boolean")
      result.measureLabels = source.measureLabels;
    if (typeof source.snapEnabled === "boolean")
      result.snapEnabled = source.snapEnabled;
    if (typeof source.toolLock === "boolean") result.toolLock = source.toolLock;
    if (isCountSymbol(source.countSymbol))
      result.countSymbol = source.countSymbol;
    if (typeof source.snapModes === "object" && source.snapModes !== null) {
      const stored = source.snapModes as Record<string, unknown>;
      result.snapModes = Object.fromEntries(
        SNAP_KINDS.map((kind) => [
          kind,
          typeof stored[kind] === "boolean"
            ? stored[kind]
            : DEFAULT_SNAP_MODES[kind],
        ]),
      ) as SnapModes;
      // Saved before Centre existed, Nearest was only ever the default, not a choice.
      if (typeof stored.centre !== "boolean")
        result.snapModes.nearest = DEFAULT_SNAP_MODES.nearest;
    }
    if (typeof source.bottomDockHeight === "number") {
      result.bottomDockHeight = clamp(
        source.bottomDockHeight,
        BOTTOM_DOCK_MIN_HEIGHT,
        BOTTOM_DOCK_MAX_HEIGHT,
      );
    }
    return result;
  } catch {
    return {};
  }
}

function defaultState(): MarkupsUiState {
  return {
    bottomDockOpen: false,
    listReveals: 0,
    measureLabels: true,
    bottomDockHeight: 260,
    selectedAnnotationId: null,
    selectedPageIndex: null,
    armedToolId: null,
    snapEnabled: true,
    snapModes: DEFAULT_SNAP_MODES,
    toolLock: false,
    countSymbol: "check",
  };
}

function initialState(): MarkupsUiState {
  return { ...defaultState(), ...loadPersisted() };
}

let state: MarkupsUiState = initialState();
const listeners = new Set<() => void>();

function persist(): void {
  try {
    const subset = Object.fromEntries(
      PERSISTED_KEYS.map((key) => [key, state[key]]),
    );
    localStorage.setItem(STORAGE_KEY, JSON.stringify(subset));
  } catch {
    // Storage can be full or blocked; the layout then simply is not remembered.
  }
}

export function getMarkupsUiState(): MarkupsUiState {
  return state;
}

export function subscribeMarkupsUi(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Applies `patch` (sizes are clamped) and notifies subscribers when something changed. */
export function setMarkupsUi(patch: Partial<MarkupsUiState>): void {
  const next: MarkupsUiState = { ...state, ...patch };
  next.bottomDockHeight = clamp(
    next.bottomDockHeight,
    BOTTOM_DOCK_MIN_HEIGHT,
    BOTTOM_DOCK_MAX_HEIGHT,
  );
  const changed = (Object.keys(next) as (keyof MarkupsUiState)[]).some(
    (key) => next[key] !== state[key],
  );
  if (!changed) return;
  const persistedChanged = PERSISTED_KEYS.some(
    (key) => next[key] !== state[key],
  );
  state = next;
  if (persistedChanged) persist();
  for (const listener of [...listeners]) listener();
}

export function toggleMeasureLabels(): void {
  setMarkupsUi({ measureLabels: !state.measureLabels });
}

export function toggleSnap(): void {
  setMarkupsUi({ snapEnabled: !state.snapEnabled });
}

export function toggleSnapMode(kind: SnapKind): void {
  setMarkupsUi({
    snapModes: { ...state.snapModes, [kind]: !state.snapModes[kind] },
  });
}

export function toggleToolLock(): void {
  setMarkupsUi({ toolLock: !state.toolLock });
}

export function toggleBottomDock(): void {
  setMarkupsUi({ bottomDockOpen: !state.bottomDockOpen });
}

/** Subscribes to one slice of the state; `select` must return a primitive or a stable reference. */
export function useMarkupsUi<T>(select: (state: MarkupsUiState) => T): T {
  return useSyncExternalStore(subscribeMarkupsUi, () => select(state));
}

export function resetMarkupsUiForTests(): void {
  state = defaultState();
  listeners.clear();
}
