/** What `file_disk_state` reports about a file on disk: the scratch image of an external edit, or an open document. */
export type ScratchState =
  | { availability: "present"; size: number; modifiedMs: number }
  | { availability: "gone" | "unavailable" };

export type WatchVerdict = "idle" | "read" | "lost";

/** Editors write in several steps, so a change is read only once it held for two polls. */
export const POLLS_TO_SETTLE = 2;

/** A save that deletes and renames the file is "gone" for a moment; this many polls in a row is for good. */
export const POLLS_BEFORE_LOST = 5;

/** Pixels above which the image is not sent to an editor (RGBA bytes + PNG copy would be several hundred MB). */
export const MAX_EDIT_PIXELS = 100_000_000;

/** Largest file read back from the editor. */
export const MAX_EDITED_BYTES = 256 * 1024 * 1024;

const sameFile = (a: ScratchState, b: ScratchState): boolean =>
  a.availability === "present" && b.availability === "present" && a.size === b.size && a.modifiedMs === b.modifiedMs;

/**
 * Feeds disk states in, returns what to do. "read" means the file changed since
 * the last read and has stopped changing; "lost" means it is gone for good.
 */
export function createChangeDetector(initial: ScratchState) {
  let seen = initial;
  let pending: ScratchState | null = null;
  let stablePolls = 0;
  let missingPolls = 0;

  return {
    observe(state: ScratchState): WatchVerdict {
      if (state.availability !== "present") {
        missingPolls += 1;
        return missingPolls >= POLLS_BEFORE_LOST ? "lost" : "idle";
      }
      missingPolls = 0;
      if (sameFile(state, seen)) {
        pending = null;
        return "idle";
      }
      if (pending && sameFile(state, pending)) {
        stablePolls += 1;
      } else {
        pending = state;
        stablePolls = 1;
      }
      if (stablePolls < POLLS_TO_SETTLE) return "idle";
      seen = state;
      pending = null;
      return "read";
    },
  };
}

export function exceedsEditPixels(width: number, height: number): boolean {
  return width * height > MAX_EDIT_PIXELS;
}
