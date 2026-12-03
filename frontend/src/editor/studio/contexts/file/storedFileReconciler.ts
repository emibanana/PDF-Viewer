import { createStirlingFile, type StirlingFileStub } from "@editor/types/fileContext";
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

async function reload(stub: StirlingFileStub, path: string, port: ReconcilePort): Promise<void> {
  const file = await readPathAsFile(path);
  port.putFile(stub.id, file);
  const updates: Partial<StirlingFileStub> = {
    size: file.size,
    lastModified: file.lastModified,
    isDirty: false,
    diskConflictAt: undefined,
    diskReloadedAt: Date.now(),
  };
  port.updateStub(stub.id, updates);
  port.reprocessFile(stub.id);
  // The stored copy is what the next session restores, so it must not keep the old bytes.
  await fileStorage.storeStirlingFile(createStirlingFile(file, stub.id), { ...stub, ...updates });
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
    if (stub.isDirty && !discarding.has(lower(path))) continue;
    try {
      await reload(stub, path, port);
    } catch (error) {
      console.error("Could not reload", path, error);
    }
  }
  for (const location of wanted) discarding.delete(location);
}
