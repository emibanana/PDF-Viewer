import { invoke } from "@tauri-apps/api/core";
import { createChangeDetector, type ScratchState } from "@editor/services/externalEditWatch";

type Detector = ReturnType<typeof createChangeDetector>;

/** What the polls of one open file have seen, keyed by lower-cased path. */
const detectors = new Map<string, Detector>();
/** Bumped by every rebaseline, so a poll that read the disk before it is thrown away. */
const epochs = new Map<string, number>();

const keyOf = (path: string) => path.toLowerCase();

const readDiskState = (path: string): Promise<ScratchState> => invoke<ScratchState>("file_disk_state", { path });

/**
 * Polls one open file's place on disk. "changed" means another program rewrote it since the
 * last poll and it has stopped changing (so a save in progress is not read half done). The
 * first poll of a path only records how it stands, so a file is judged against what was on disk
 * when the app first looked, not against what a reader loaded earlier.
 */
export async function checkDiskFile(path: string, read = readDiskState): Promise<"idle" | "changed"> {
  const key = keyOf(path);
  const epoch = epochs.get(key) ?? 0;
  const state = await read(path).catch((): ScratchState => ({ availability: "unavailable" }));
  if ((epochs.get(key) ?? 0) !== epoch) return "idle";
  const detector = detectors.get(key);
  if (!detector) {
    if (state.availability === "present") detectors.set(key, createChangeDetector(state));
    return "idle";
  }
  return detector.observe(state) === "read" ? "changed" : "idle";
}

/**
 * Starts the next poll of `path` from whatever is on disk then. Call it after the app writes the
 * file, so its own save is not reported as someone else's.
 */
export function rebaselineDiskFile(path: string): void {
  const key = keyOf(path);
  detectors.delete(key);
  epochs.set(key, (epochs.get(key) ?? 0) + 1);
}

/** Forgets the paths that are no longer open, so a file closed and reopened is judged afresh. */
export function pruneDiskWatch(openPaths: ReadonlySet<string>): void {
  const keep = new Set([...openPaths].map(keyOf));
  for (const key of [...detectors.keys()]) if (!keep.has(key)) detectors.delete(key);
}

/** Forgets every path; for tests. */
export function resetDiskWatch(): void {
  detectors.clear();
  epochs.clear();
}
