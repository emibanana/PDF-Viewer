import { useSyncExternalStore } from "react";
import { checkForAppUpdate, getAppVersion, type AvailableUpdate } from "@editor/services/appUpdate";

export type AppUpdateState =
  | { status: "idle" }
  | { status: "checking" }
  | { status: "upToDate"; current: string; latest: string }
  | { status: "available"; current: string; update: AvailableUpdate }
  | { status: "error" };

const AUTO_CHECK_KEY = "pdfviewer.updates.autoCheck";
const NOTIFIED_KEY = "pdfviewer.updates.notifiedVersion";

let state: AppUpdateState = { status: "idle" };
let inFlight: Promise<AppUpdateState> | null = null;
const listeners = new Set<() => void>();

function setState(next: AppUpdateState): void {
  state = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useAppUpdateState(): AppUpdateState {
  return useSyncExternalStore(subscribe, () => state);
}

/** Looks for a newer release now. Calls made while a check is running share it. */
export function checkForUpdateNow(): Promise<AppUpdateState> {
  if (inFlight) return inFlight;
  setState({ status: "checking" });
  inFlight = (async (): Promise<AppUpdateState> => {
    try {
      const current = await getAppVersion();
      if (!current) {
        setState({ status: "idle" });
        return state;
      }
      const result = await checkForAppUpdate(current);
      setState(
        result.kind === "available"
          ? { status: "available", current, update: result.update }
          : { status: "upToDate", current, latest: result.latest },
      );
    } catch (error) {
      console.warn("[appUpdate] check failed:", error);
      setState({ status: "error" });
    }
    return state;
  })().finally(() => {
    inFlight = null;
  });
  return inFlight;
}

export function isAutoCheckEnabled(): boolean {
  return localStorage.getItem(AUTO_CHECK_KEY) !== "false";
}

export function setAutoCheckEnabled(enabled: boolean): void {
  localStorage.setItem(AUTO_CHECK_KEY, String(enabled));
}

/** True the first time `version` is announced; the startup notice must not repeat on every launch. */
export function claimUpdateNotice(version: string): boolean {
  if (localStorage.getItem(NOTIFIED_KEY) === version) return false;
  localStorage.setItem(NOTIFIED_KEY, version);
  return true;
}
