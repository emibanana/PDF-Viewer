/**
 * Makes the EmbedPDF store's `getState()` return one shared snapshot until the state changes.
 *
 * Upstream builds a new `{ core: {...}, plugins: {...} }` copy on every call, and calls it once
 * per listener per dispatch; the annotation plugin also reaches it several times per annotation
 * per render (lock and interaction checks), and the interaction manager on every pointer event.
 * On a page with a few hundred markups that copying was the largest single cost of a zoom frame.
 *
 * The store mutates `state.core` and `state.plugins[id]` in place, so the snapshot cannot be
 * checked by identity. Every such write happens either between `isDispatching = true` and
 * `isDispatching = false` or in `addPluginReducer`, so the snapshot is dropped at each of those.
 * Callers treat the returned object as read-only, as they must already: it is shared now.
 */

interface StoreState {
  core: object;
  plugins: Record<string, unknown>;
}

/** The members of `@embedpdf/core`'s `Store` this relies on. */
export interface CacheableStore {
  state: StoreState;
  isDispatching: boolean;
  getState(): StoreState;
  addPluginReducer(...args: unknown[]): unknown;
}

const installed = new WeakSet<object>();

export function installStoreStateCache(store: CacheableStore): void {
  if (installed.has(store)) return;
  installed.add(store);

  let snapshot: StoreState | null = null;
  let dispatching = store.isDispatching;

  Object.defineProperty(store, "isDispatching", {
    configurable: true,
    enumerable: true,
    get: () => dispatching,
    set: (value: boolean) => {
      dispatching = value;
      snapshot = null;
    },
  });

  const getState = store.getState.bind(store);
  store.getState = () => {
    if (dispatching) return getState();
    snapshot ??= getState();
    return snapshot;
  };

  const addPluginReducer = store.addPluginReducer.bind(store);
  store.addPluginReducer = (...args: unknown[]) => {
    snapshot = null;
    return addPluginReducer(...args);
  };
}
