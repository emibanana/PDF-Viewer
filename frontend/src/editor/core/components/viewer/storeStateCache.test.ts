import { describe, expect, it } from "vitest";
import { PluginRegistry } from "@embedpdf/core";
import {
  installStoreStateCache,
  type CacheableStore,
} from "@editor/components/viewer/storeStateCache";

type Counter = { count: number };
type Action = { type: string };

function cachedStore() {
  const registry = new PluginRegistry({} as never);
  const store = registry.getStore() as unknown as CacheableStore & {
    dispatchToPlugin(id: string, action: Action): unknown;
    dispatch(action: Action): unknown;
    subscribe(
      listener: (action: Action, next: unknown, prev: unknown) => void,
    ): () => void;
  };
  store.addPluginReducer(
    "counter",
    (state: Counter, action: Action) =>
      action.type === "inc" ? { count: state.count + 1 } : state,
    { count: 0 },
  );
  installStoreStateCache(store);
  return store;
}

const counter = (state: { plugins: Record<string, unknown> }) =>
  (state.plugins.counter as Counter).count;

describe("installStoreStateCache", () => {
  it("hands out one snapshot until the state changes", () => {
    const store = cachedStore();
    expect(store.getState()).toBe(store.getState());
  });

  it("gives listeners and later readers the state after a plugin dispatch", () => {
    const store = cachedStore();
    const before = store.getState();
    const seen: number[] = [];
    store.subscribe((_action, next, prev) => {
      seen.push(counter(next as never), counter(prev as never));
    });
    store.dispatchToPlugin("counter", { type: "inc" });
    expect(seen).toEqual([1, 0]);
    expect(counter(store.getState())).toBe(1);
    expect(counter(before)).toBe(0);
  });

  it("refreshes after a global dispatch and after a reducer is added", () => {
    const store = cachedStore();
    store.getState();
    store.dispatch({ type: "inc" });
    expect(counter(store.getState())).toBe(1);

    const snapshot = store.getState();
    store.addPluginReducer("other", (s: unknown) => s, { ready: true });
    expect(store.getState()).not.toBe(snapshot);
    expect(store.getState().plugins.other).toEqual({ ready: true });
  });

  it("still refuses reads from inside a reducer", () => {
    const store = cachedStore();
    store.addPluginReducer(
      "reader",
      (s: unknown, action: Action) => {
        if (action.type === "read") store.getState();
        return s;
      },
      {},
    );
    expect(() => store.dispatchToPlugin("reader", { type: "read" })).toThrow(
      /reducer is executing/,
    );
    expect(counter(store.getState())).toBe(0);
  });
});
