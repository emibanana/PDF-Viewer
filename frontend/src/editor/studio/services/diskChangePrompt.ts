import { useSyncExternalStore } from "react";

export type DiskChangeDecision = "reload" | "keep";

interface Pending {
  name: string;
  resolve: (decision: DiskChangeDecision) => void;
}

let pending: Pending | null = null;
const listeners = new Set<() => void>();

function setPending(next: Pending | null): void {
  pending = next;
  for (const listener of [...listeners]) listener();
}

/**
 * Asks whether to take the version on disk or keep the edits in the app, for a file another
 * program changed while it had unsaved edits. A second ask while one is open keeps, so the
 * app's edits are never dropped by a dialog nobody answered.
 */
export function askDiskChange(name: string): Promise<DiskChangeDecision> {
  if (pending) return Promise.resolve("keep");
  return new Promise((resolve) => setPending({ name, resolve }));
}

export function answerDiskChange(decision: DiskChangeDecision): void {
  const current = pending;
  setPending(null);
  current?.resolve(decision);
}

/** The name of the file the open dialog is about, or null while none is open. */
export function useDiskChangeName(): string | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => pending?.name ?? null,
  );
}
