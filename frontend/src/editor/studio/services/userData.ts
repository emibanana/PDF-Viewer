import { invoke } from "@tauri-apps/api/core";
import { isTauriRuntime } from "@editor/services/tauriFiles";

/**
 * Everything the app remembers about the user (preferences, saved signatures,
 * hotkeys, tool defaults) lives in one file in the per-user config folder,
 * `%APPDATA%\app.pdfviewer.desktop\user-data.json`, so it survives a reinstall
 * and is the one place to back up or delete.
 *
 * The app code keeps reading and writing localStorage. This module loads the file
 * into localStorage before the app starts, then mirrors every later write back to
 * the file. Hooking localStorage covers every setting at once, including ones
 * added later, instead of each feature learning about the file.
 */

const FILE_VERSION = 1;
const FLUSH_DELAY_MS = 300;

/** Device- and session-bound keys that must not follow the user's data around. */
const NOT_PERSISTED_PREFIXES = [
  "stirling.indexeddb.",
  "stirling.workbench.",
  "stirling.navFooter.",
  "stirling.notifications.",
  "stirling.signing.seenActivity.",
  "stirling-pending-destination",
  "stirling_jwt",
  "stirling_browser_id",
  "stirling_post_login_path",
  "stirling_last_401_redirect",
  "stirling-self-reported-admin",
  "server_url",
];

export function isPersistedKey(key: string): boolean {
  return !NOT_PERSISTED_PREFIXES.some((prefix) => key.startsWith(prefix));
}

export type UserDataEntries = Record<string, string>;

export function snapshotEntries(storage: Storage): UserDataEntries {
  const entries: UserDataEntries = {};
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key === null || !isPersistedKey(key)) continue;
    const value = storage.getItem(key);
    if (value !== null) entries[key] = value;
  }
  return entries;
}

export function serializeUserData(entries: UserDataEntries): string {
  return JSON.stringify({ version: FILE_VERSION, localStorage: entries }, null, 2);
}

/** The saved entries, or null when the text is not a user data file. */
export function parseUserData(text: string): UserDataEntries | null {
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== "object" || parsed === null) return null;
    const stored = (parsed as { localStorage?: unknown }).localStorage;
    if (typeof stored !== "object" || stored === null) return null;
    const entries: UserDataEntries = {};
    for (const [key, value] of Object.entries(stored)) {
      if (typeof value === "string" && isPersistedKey(key)) entries[key] = value;
    }
    return entries;
  } catch {
    return null;
  }
}

/** Disk wins: keys the file does not have are removed, so a deletion made in one window sticks. */
export function applyEntries(storage: Storage, entries: UserDataEntries): void {
  for (const key of Object.keys(snapshotEntries(storage))) {
    if (!(key in entries)) storage.removeItem(key);
  }
  for (const [key, value] of Object.entries(entries)) storage.setItem(key, value);
}

let flushTimer: ReturnType<typeof setTimeout> | undefined;
let writes: Promise<unknown> = Promise.resolve();

function flushNow(): void {
  if (flushTimer === undefined) return;
  clearTimeout(flushTimer);
  flushTimer = undefined;
  const contents = serializeUserData(snapshotEntries(localStorage));
  writes = writes
    .then(() => invoke("user_data_write", { contents }))
    .catch((error) => console.error("[userData] Could not save user data", error));
}

function scheduleFlush(): void {
  if (flushTimer !== undefined) clearTimeout(flushTimer);
  flushTimer = setTimeout(flushNow, FLUSH_DELAY_MS);
}

function mirrorLocalStorageWrites(): void {
  const proto = Storage.prototype;
  const { setItem, removeItem, clear } = proto;
  proto.setItem = function (this: Storage, key: string, value: string) {
    setItem.call(this, key, value);
    if (this === localStorage && isPersistedKey(key)) scheduleFlush();
  };
  proto.removeItem = function (this: Storage, key: string) {
    removeItem.call(this, key);
    if (this === localStorage && isPersistedKey(key)) scheduleFlush();
  };
  proto.clear = function (this: Storage) {
    clear.call(this);
    if (this === localStorage) scheduleFlush();
  };
  window.addEventListener("pagehide", flushNow);
}

/**
 * Loads the user data file into localStorage and starts mirroring writes back.
 * Must finish before anything reads a setting. The first run after an update
 * has no file yet, so what localStorage already holds becomes the file.
 */
export async function hydrateUserData(): Promise<void> {
  if (!isTauriRuntime()) return;
  let text: string | null;
  try {
    text = await invoke<string | null>("user_data_read");
  } catch (error) {
    // An unreadable file must not be replaced by this session's settings.
    console.error("[userData] Could not read user data; settings will not be saved", error);
    return;
  }
  const saved = text === null ? null : parseUserData(text);
  if (saved) applyEntries(localStorage, saved);
  mirrorLocalStorageWrites();
  if (!saved) scheduleFlush();
}
