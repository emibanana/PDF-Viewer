import { useSyncExternalStore } from "react";

/**
 * The one open question a prompt dialog shows, as a store a host component can subscribe to.
 * `get` and `set` are for the service that asks; `use` reads a value derived from it in render.
 */
export function createPendingStore<T>() {
  let pending: T | null = null;
  const listeners = new Set<() => void>();
  return {
    get: (): T | null => pending,
    set(next: T | null): void {
      pending = next;
      for (const listener of [...listeners]) listener();
    },
    use<R>(select: (value: T | null) => R): R {
      return useSyncExternalStore(
        (listener) => {
          listeners.add(listener);
          return () => {
            listeners.delete(listener);
          };
        },
        () => select(pending),
      );
    },
  };
}
