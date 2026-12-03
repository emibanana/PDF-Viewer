import { useSyncExternalStore } from "react";

export type UnsavedDecision = "save" | "discard" | "cancel";

interface Pending {
  resolve: (decision: UnsavedDecision) => void;
}

let pending: Pending | null = null;
const listeners = new Set<() => void>();

function setPending(next: Pending | null): void {
  pending = next;
  for (const listener of [...listeners]) listener();
}

/**
 * Asks whether to save, discard or keep working on what is unsaved. Resolves after the host has
 * run the save when the answer is `save`. A second ask while one is open counts as a cancel, so
 * two closes in a row never stack dialogs.
 */
export function askUnsaved(): Promise<UnsavedDecision> {
  if (pending) return Promise.resolve("cancel");
  return new Promise((resolve) => setPending({ resolve }));
}

export function answerUnsaved(decision: UnsavedDecision): void {
  const current = pending;
  setPending(null);
  current?.resolve(decision);
}

export function useUnsavedPromptOpen(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => pending !== null,
  );
}

const POLL_MS = 50;
/** A save to disk can wait on a Save As dialog, so this is generous. */
const SAVE_WAIT_MS = 120_000;

/**
 * Resolves true once `settled()` holds, false if it still does not after {@link SAVE_WAIT_MS}.
 * The save runs its last steps after it returns, and the file state it clears is read from refs
 * the next render refreshes, so the answer is polled rather than awaited.
 */
export function waitUntilSettled(settled: () => boolean): Promise<boolean> {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    const check = () => {
      if (settled()) resolve(true);
      else if (Date.now() - startedAt > SAVE_WAIT_MS) resolve(false);
      else setTimeout(check, POLL_MS);
    };
    check();
  });
}

/**
 * The shared "leaving with unsaved work" flow: asks, saves on request, and answers whether the
 * caller may go on. A save that did not take (cancelled dialog, failed write) keeps the caller
 * where it is, so a Save-and-close never closes over unsaved work.
 */
export async function confirmLeaveUnsaved(isStillUnsaved: () => boolean): Promise<boolean> {
  const decision = await askUnsaved();
  if (decision === "discard") return true;
  if (decision === "cancel") return false;
  return waitUntilSettled(() => !isStillUnsaved());
}
