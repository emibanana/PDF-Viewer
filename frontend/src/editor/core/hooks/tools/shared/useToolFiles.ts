import { useMemo, useSyncExternalStore } from "react";
import { useAllFiles } from "@editor/contexts/FileContext";
import { useViewer } from "@editor/contexts/ViewerContext";
import { useNavigationState } from "@editor/contexts/NavigationContext";
import type { FileId, StirlingFile } from "@editor/types/fileContext";

/**
 * Where a tool's files start from: `viewed` is the file on screen, plus any the
 * user ticks; `all` is every open file, less any the user unticks (Merge).
 */
export type ToolFileScope = "viewed" | "all";

// The ids whose tick differs from the scope's default. A finished run gives its
// files new ids, so the next run starts from the default again.
let toggled: ReadonlySet<FileId> = new Set();
const listeners = new Set<() => void>();

function setToggled(next: ReadonlySet<FileId>) {
  toggled = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function toggleToolFile(id: FileId) {
  const next = new Set(toggled);
  if (!next.delete(id)) next.add(id);
  setToggled(next);
}

/** Flips exactly `ids` away from the scope's default. */
export function setToggledToolFiles(ids: Iterable<FileId>) {
  setToggled(new Set(ids));
}

export function resetToolFiles() {
  if (toggled.size > 0) setToggled(new Set());
}

/** The open files the active tool will process, the viewed one first. */
export function useToolFiles(scope: ToolFileScope = "viewed"): StirlingFile[] {
  const { activeFileIndex } = useViewer();
  const { files } = useAllFiles();
  const { workbench } = useNavigationState();
  const flipped = useSyncExternalStore(subscribe, () => toggled);

  return useMemo(() => {
    const viewed = files[activeFileIndex];
    if (scope === "all" || workbench !== "viewer" || !viewed)
      return scope === "all"
        ? files.filter((file) => !flipped.has(file.fileId))
        : files;
    return [
      viewed,
      ...files.filter((file) => file !== viewed && flipped.has(file.fileId)),
    ];
  }, [scope, workbench, files, activeFileIndex, flipped]);
}
