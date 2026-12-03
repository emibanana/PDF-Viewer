import { createPendingStore } from "@editor/services/pendingStore";

export type DiskChangeDecision = "reload" | "keep";

interface Pending {
  name: string;
  resolve: (decision: DiskChangeDecision) => void;
}

const store = createPendingStore<Pending>();

/**
 * Asks whether to take the version on disk or keep the edits in the app, for a file another
 * program changed while it had unsaved edits. A second ask while one is open keeps, so the
 * app's edits are never dropped by a dialog nobody answered.
 */
export function askDiskChange(name: string): Promise<DiskChangeDecision> {
  if (store.get()) return Promise.resolve("keep");
  return new Promise((resolve) => store.set({ name, resolve }));
}

export function answerDiskChange(decision: DiskChangeDecision): void {
  const current = store.get();
  store.set(null);
  current?.resolve(decision);
}

/** The name of the file the open dialog is about, or null while none is open. */
export function useDiskChangeName(): string | null {
  return store.use((pending) => pending?.name ?? null);
}
