import { createQuickKey, type StirlingFileStub } from "@editor/types/fileContext";
import { fileStorage } from "@editor/services/fileStorage";
import { readPathAsFile } from "@editor/services/tauriFiles";
import type { ReconcilePort } from "@editor-core/contexts/file/storedFileReconciler";

export * from "@editor-core/contexts/file/storedFileReconciler";

const lower = (path: string) => path.toLowerCase();

/** Paths whose open copies are reloaded even with unsaved edits, because the user chose to. */
const discarding = new Set<string>();

/** The next `reconcileOpenFiles` for these paths replaces unsaved edits with what is on disk. */
export function discardEditsAt(paths: string[]): void {
  for (const path of paths) discarding.add(lower(path));
}

/** Names of the files reloaded since the last {@link takeReloadedNames}, so the caller can tell what a call did. */
let reloaded: string[] = [];

/** The names of the files `reconcileOpenFiles` has reloaded since this was last called. */
export function takeReloadedNames(): string[] {
  const names = reloaded;
  reloaded = [];
  return names;
}

async function reload(stub: StirlingFileStub, path: string, port: ReconcilePort, force: boolean): Promise<void> {
  const file = await readPathAsFile(path);
  // The read takes a moment: the file may have been closed, or edited, meanwhile.
  const current = port.getStub(stub.id);
  if (!current || (current.isDirty && !force)) return;
  port.putFile(stub.id, file);
  const updates: Partial<StirlingFileStub> = {
    size: file.size,
    lastModified: file.lastModified,
    quickKey: createQuickKey(file),
    isDirty: false,
    diskConflictAt: undefined,
    diskReloadedAt: Date.now(),
    // Both describe the old bytes; reprocessing below derives them again.
    thumbnailUrl: undefined,
    processedFile: undefined,
  };
  port.updateStub(stub.id, updates);
  port.reprocessFile(stub.id);
  reloaded.push(stub.name);
  // The stored copy is what the next session restores, so it must not keep the old bytes.
  await fileStorage.updateFileMetadata(stub.id, {
    data: file,
    size: file.size,
    lastModified: file.lastModified,
    quickKey: updates.quickKey,
    thumbnail: undefined,
  });
}

/**
 * Re-reads every open file that came from one of `locations` and swaps the new bytes in place,
 * so the viewer and the sidebar show what is on disk. Files with unsaved edits are left alone
 * unless {@link discardEditsAt} named their path: the caller asks the user first.
 */
export async function reconcileOpenFiles(locations: string[], port: ReconcilePort): Promise<void> {
  const wanted = new Set(locations.map(lower));
  for (const stub of port.listStubs()) {
    const path = stub.localFilePath;
    if (!path || !wanted.has(lower(path))) continue;
    const force = discarding.has(lower(path));
    if (stub.isDirty && !force) continue;
    try {
      await reload(stub, path, port, force);
    } catch (error) {
      console.error("Could not reload", path, error);
    }
  }
  for (const location of wanted) discarding.delete(location);
}
