import { createElement } from "react";
import { Loader } from "@mantine/core";
import i18n from "i18next";
import { alert, dismissToast } from "@editor/components/toast";
import { showSaveError } from "@editor/services/saveErrorStore";

export interface SaveFailureContext {
  fileName: string;
  retry?: () => void;
  saveCopy?: () => void;
}

const TOAST_ID = "save-progress";
/** The spinner stays at least this long, so a fast save is still seen rather than flashed. */
const MIN_SPINNER_MS = 600;
const SAVED_VISIBLE_MS = 2200;

type Outcome = "saved" | "failed" | "cancelled";

interface Session {
  depth: number;
  outcome: Outcome;
  shownAt: number;
  finishTimer: ReturnType<typeof setTimeout> | null;
}

let session: Session | null = null;

function showProgress(fileName: string): void {
  alert({
    id: TOAST_ID,
    alertType: "neutral",
    title: i18n.t("saveProgress.saving", "Saving..."),
    body: fileName,
    privateBody: true,
    isPersistentPopup: true,
    expandable: false,
    location: "bottom-right",
    icon: createElement(Loader, { size: 18, "aria-label": i18n.t("saveProgress.saving", "Saving...") }),
  });
}

function showSaved(fileName: string): void {
  alert({
    id: TOAST_ID,
    alertType: "success",
    title: i18n.t("saveProgress.saved", "Saved"),
    body: fileName,
    privateBody: true,
    expandable: false,
    location: "bottom-right",
    durationMs: SAVED_VISIBLE_MS,
  });
}

function finish(done: Session, fileName: string): void {
  session = null;
  if (done.outcome === "saved") showSaved(fileName);
  else dismissToast(TOAST_ID);
}

function noteOutcome(next: Outcome): void {
  if (!session) return;
  const rank: Record<Outcome, number> = { saved: 0, cancelled: 1, failed: 2 };
  if (rank[next] > rank[session.outcome]) session.outcome = next;
}

/**
 * Shows a "Saving..." toast with a spinner, bottom right, from the moment `work` starts until it
 * ends, then "Saved" for a moment. Saves started inside it (one per file) share the toast. A
 * failure or a cancellation reported while it runs (`markSaveFailed`, `noteSaveCancelled`) takes
 * the toast down without "Saved". `work` rejecting counts as a failure and is rethrown.
 */
export async function trackSave<T>(fileName: string, work: () => Promise<T>): Promise<T> {
  if (session?.finishTimer) {
    clearTimeout(session.finishTimer);
    session.finishTimer = null;
  }
  const started = session ?? { depth: 0, outcome: "saved" as Outcome, shownAt: Date.now(), finishTimer: null };
  if (!session) {
    session = started;
    showProgress(fileName);
  }
  if (started.depth === 0) started.outcome = "saved";
  started.depth += 1;
  try {
    return await work();
  } catch (error) {
    noteOutcome("failed");
    throw error;
  } finally {
    started.depth -= 1;
    if (started.depth === 0) {
      const wait = Math.max(0, MIN_SPINNER_MS - (Date.now() - started.shownAt));
      if (wait === 0) finish(started, fileName);
      else started.finishTimer = setTimeout(() => finish(started, fileName), wait);
    }
  }
}

export function markSaveFailed(): void {
  noteOutcome("failed");
}

export function noteSaveCancelled(): void {
  noteOutcome("cancelled");
}

/** Takes the progress toast down at once and opens the dialog that names the cause. */
export function reportSaveFailure(error: unknown, context: SaveFailureContext): void {
  markSaveFailed();
  dismissToast(TOAST_ID);
  showSaveError({ error, context });
}

export function resetSaveFeedbackForTests(): void {
  if (session?.finishTimer) clearTimeout(session.finishTimer);
  session = null;
}
