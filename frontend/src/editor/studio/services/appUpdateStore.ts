import { useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { openExternal } from "@editor/platform/openExternal";
import { checkForAppUpdate, getAppVersion, type AvailableUpdate } from "@editor/services/appUpdate";

export type AppUpdateState =
  | { status: "idle" }
  | { status: "checking" }
  | { status: "upToDate"; current: string; latest: string }
  | { status: "available"; current: string; update: AvailableUpdate }
  | { status: "error" };

export type UpdateInstallState =
  | { phase: "idle" }
  | { phase: "downloading"; received: number; total: number | null }
  | { phase: "ready"; path: string }
  | { phase: "installing" }
  | { phase: "error"; message: string };

const AUTO_CHECK_KEY = "pdfviewer.updates.autoCheck";
const NOTIFIED_KEY = "pdfviewer.updates.notifiedVersion";

let state: AppUpdateState = { status: "idle" };
let inFlight: Promise<AppUpdateState> | null = null;
let installState: UpdateInstallState = { phase: "idle" };
let dialogOpen = false;
const listeners = new Set<() => void>();

function notify(): void {
  listeners.forEach((listener) => listener());
}

function setState(next: AppUpdateState): void {
  state = next;
  notify();
}

function setInstallState(next: UpdateInstallState): void {
  installState = next;
  notify();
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

export function useUpdateInstallState(): UpdateInstallState {
  return useSyncExternalStore(subscribe, () => installState);
}

export function useUpdateDialogOpen(): boolean {
  return useSyncExternalStore(subscribe, () => dialogOpen);
}

export function openUpdateDialog(): void {
  dialogOpen = true;
  notify();
}

export function closeUpdateDialog(): void {
  dialogOpen = false;
  notify();
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Downloads the update's per-user installer. A release without one falls back to its page in the
 * browser. Calls made while a download runs or after it finished do nothing.
 */
export async function startUpdateDownload(update: AvailableUpdate): Promise<void> {
  const { installer } = update;
  if (!installer) {
    await openExternal(update.url);
    return;
  }
  if (installState.phase === "downloading" || installState.phase === "ready") return;
  setInstallState({ phase: "downloading", received: 0, total: installer.size });
  const unlisten = await listen<{ received: number }>("app-update-progress", (event) => {
    if (installState.phase === "downloading") {
      setInstallState({ phase: "downloading", received: event.payload.received, total: installer.size });
    }
  });
  try {
    const path = await invoke<string>("download_update", {
      url: installer.url,
      expectedSize: installer.size,
      expectedSha256: installer.sha256,
    });
    setInstallState({ phase: "ready", path });
  } catch (error) {
    console.warn("[appUpdate] download failed:", error);
    setInstallState({ phase: "error", message: errorMessage(error) });
  } finally {
    unlisten();
  }
}

/** Starts the downloaded installer; the app closes its windows (asking about unsaved work first). */
export async function installDownloadedUpdate(): Promise<void> {
  if (installState.phase !== "ready") return;
  const { path } = installState;
  setInstallState({ phase: "installing" });
  try {
    await invoke("install_update", { path });
  } catch (error) {
    console.warn("[appUpdate] install failed:", error);
    setInstallState({ phase: "error", message: errorMessage(error) });
  }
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
