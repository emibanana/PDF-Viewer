/**
 * FolderContext - state management for the folder hierarchy.
 *
 * Two kinds of folder share one list: `virtual` folders live in IndexedDB and
 * only group files inside the app; `local` folders mount a directory on disk
 * and present its subfolders. Nothing here talks to a server.
 */

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import i18n from "i18next";
import { virtualFolderStorage } from "@editor/services/virtualFolderStorage";
import { localFolderStorage } from "@editor/services/localFolderStorage";
import {
  FolderBreadcrumbEntry,
  FolderId,
  FolderKind,
  FolderRecord,
  FolderTreeNode,
  ROOT_FOLDER_ID,
  diskFolderId,
  diskFolderPath,
  folderKind,
  isDiskFolderId,
  pickFolderColor,
} from "@editor/types/folder";
import { directoryKey } from "@editor/services/localFolderStorage";
import { makeDiskDirectory } from "@editor/services/localFolderContents";
import { useIndexedDB } from "@editor/contexts/IndexedDBContext";
import { getFolderChain } from "@editor/utils/folderPath";

interface FolderContextValue {
  folders: FolderRecord[];
  foldersById: Map<FolderId, FolderRecord>;
  tree: FolderTreeNode[];
  loading: boolean;
  error: string | null;
  /** Push a user-visible error string to the banner; null clears it. */
  setError: (msg: string | null) => void;

  currentFolderId: FolderId | null;
  setCurrentFolderId: (id: FolderId | null) => void;

  breadcrumbs: FolderBreadcrumbEntry[];

  /** Re-read the stored folders (cheap; for revision-driven refresh). */
  refresh: () => Promise<void>;
  /** Create a folder. A child takes its parent's kind; only a root create chooses. */
  createFolder: (
    name: string,
    parentFolderId?: FolderId | null,
    kind?: FolderKind,
  ) => Promise<FolderRecord>;
  renameFolder: (id: FolderId, name: string) => Promise<FolderRecord | null>;
  moveFolder: (
    id: FolderId,
    newParentId: FolderId | null,
  ) => Promise<FolderRecord | null>;
  updateFolderAppearance: (
    id: FolderId,
    appearance: { color?: string; icon?: string | null },
  ) => Promise<FolderRecord | null>;
  deleteFolder: (id: FolderId) => Promise<FolderId[]>;
  /** Idempotent per directory: mounting one already mounted returns its record. */
  mountLocalFolder: (directory: string, name: string) => Promise<FolderRecord>;
  registerDiskSubfolders: (parentId: FolderId, records: FolderRecord[]) => void;
  /**
   * Rebuild the records behind a disk-subfolder id, for a link arriving before any
   * listing ran. True when it sits under a known mount and is now registered.
   */
  resolveDiskFolder: (id: FolderId) => boolean;

  getChildFolderIds: (parentId: FolderId | null) => FolderId[];
  isDescendant: (candidateId: FolderId, ancestorId: FolderId | null) => boolean;
}

const FolderContext = createContext<FolderContextValue | null>(null);

interface FolderProviderProps {
  children: React.ReactNode;
}

function buildTree(folders: FolderRecord[]): FolderTreeNode[] {
  const byParent = new Map<FolderId | null, FolderRecord[]>();
  for (const folder of folders) {
    const list = byParent.get(folder.parentFolderId) ?? [];
    list.push(folder);
    byParent.set(folder.parentFolderId, list);
  }
  for (const list of byParent.values()) {
    list.sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
    );
  }
  // Cap recursion. Backend cycle detection + per-user folder cap already
  // prevent legitimately-deep chains, so any chain past this limit means
  // either a corrupted local cache or a malicious server response. Bail
  // out at the depth boundary so the JS call stack stays finite either
  // way; the user just sees the tree truncated at the bad node.
  const MAX_BUILD_DEPTH = 50;
  const build = (
    parentId: FolderId | null,
    depth: number,
  ): FolderTreeNode[] => {
    if (depth >= MAX_BUILD_DEPTH) return [];
    const direct = byParent.get(parentId) ?? [];
    return direct.map((folder) => ({
      folder,
      depth,
      children: build(folder.id, depth + 1),
    }));
  };
  return build(ROOT_FOLDER_ID, 0);
}

/** The record a subdirectory of a mount presents as: kind local, path as id. */
function diskSubfolderRecord(
  path: string,
  name: string,
  parentFolderId: FolderId,
): FolderRecord {
  const now = Date.now();
  return {
    id: diskFolderId(path),
    kind: "local",
    name,
    parentFolderId,
    directory: path,
    color: pickFolderColor(name),
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * True if `currentId` or any of its ancestors is in `removedSet`. Walks up via
 * `parentFolderId` using the pre-removal `folders` snapshot so the chain is
 * still discoverable while the cascade is in flight. Used to force-reset
 * currentFolderId when the user was browsing a folder whose ancestor just
 * got deleted (otherwise the UI strands them on a folder id that no longer
 * exists on the server).
 */
function shouldStrandedReset(
  currentId: FolderId,
  removedSet: Set<FolderId>,
  folders: FolderRecord[],
): boolean {
  const byId = new Map(folders.map((f) => [f.id, f]));
  let cursor: FolderId | null = currentId;
  // Bounded walk: max 50 levels matches the existing depth guard elsewhere
  // and protects against malformed parent cycles.
  for (let i = 0; i < 50 && cursor; i++) {
    if (removedSet.has(cursor)) return true;
    const node = byId.get(cursor);
    cursor = node?.parentFolderId ?? null;
  }
  return false;
}

export function FolderProvider({ children }: FolderProviderProps) {
  const [storedFolders, setFolders] = useState<FolderRecord[]>([]);
  // Never persisted: a directory is its own record, so a listing rebuilds these.
  const [diskSubfolders, setDiskSubfolders] = useState<
    Map<FolderId, FolderRecord[]>
  >(() => new Map());
  const folders = useMemo(() => {
    const known = new Set(storedFolders.map((f) => f.id));
    const synthesized: FolderRecord[] = [];
    for (const records of diskSubfolders.values()) {
      for (const record of records) {
        if (!known.has(record.id)) {
          known.add(record.id);
          synthesized.push(record);
        }
      }
    }
    const combined = synthesized.length
      ? [...storedFolders, ...synthesized]
      : storedFolders;
    return combined;
  }, [storedFolders, diskSubfolders]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [currentFolderId, setCurrentFolderId] = useState<FolderId | null>(
    ROOT_FOLDER_ID,
  );
  // Tick when folder state changes so consumers re-read.
  const [folderRevision, setFolderRevision] = useState(0);
  const bumpFolderRevision = useCallback(() => {
    setFolderRevision((r) => r + 1);
  }, []);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [virtual, local] = await Promise.all([
        virtualFolderStorage.getAllFolders(),
        localFolderStorage.getAllFolders(),
      ]);
      if (!mountedRef.current) return;
      setFolders([...virtual, ...local]);
    } catch (err) {
      console.error("[FolderContext] folder read failed", err);
      if (mountedRef.current) {
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh, folderRevision]);

  const foldersById = useMemo(() => {
    const map = new Map<FolderId, FolderRecord>();
    for (const folder of folders) map.set(folder.id, folder);
    return map;
  }, [folders]);

  const tree = useMemo(() => buildTree(folders), [folders]);

  const breadcrumbs = useMemo<FolderBreadcrumbEntry[]>(() => {
    // Root name is a placeholder - consumers should detect
    // `entry.id === ROOT_FOLDER_ID` and substitute their own translated label.
    return [
      { id: ROOT_FOLDER_ID, name: "All files" },
      ...getFolderChain(currentFolderId, foldersById).map(({ id, name }) => ({
        id,
        name,
      })),
    ];
  }, [currentFolderId, foldersById]);

  const getChildFolderIds = useCallback(
    (parentId: FolderId | null): FolderId[] =>
      folders.filter((f) => f.parentFolderId === parentId).map((f) => f.id),
    [folders],
  );

  const isDescendant = useCallback(
    (candidateId: FolderId, ancestorId: FolderId | null): boolean => {
      if (ancestorId === null) return true;
      let cursor: FolderId | null = candidateId;
      const seen = new Set<FolderId>();
      while (cursor !== null) {
        if (cursor === ancestorId) return true;
        if (seen.has(cursor)) return false;
        seen.add(cursor);
        cursor = foldersById.get(cursor)?.parentFolderId ?? null;
      }
      return false;
    },
    [foldersById],
  );

  const { clearFolderForFiles } = useIndexedDB();

  /** The kind of an existing folder, or throw — mutations must never guess. */
  const requireKind = useCallback(
    (id: FolderId): FolderKind => {
      const folder = foldersById.get(id);
      if (!folder) throw new Error(`Unknown folder: ${id}`);
      return folderKind(folder);
    },
    [foldersById],
  );

  const createFolder = useCallback(
    async (
      name: string,
      parentFolderId: FolderId | null = currentFolderId,
      kind?: FolderKind,
    ): Promise<FolderRecord> => {
      // A child's kind is its parent's: one subtree, one system of record.
      const effectiveKind: FolderKind =
        parentFolderId !== null
          ? requireKind(parentFolderId)
          : (kind ?? "virtual");
      if (effectiveKind === "local") {
        // A mount's subfolder is a directory: make it on disk, present it as a
        // listing would. Mount roots come from the picker, never here.
        const parent = parentFolderId ? foldersById.get(parentFolderId) : null;
        if (!parent?.directory) {
          throw new Error(
            i18n.t(
              "filesPage.error.createOutsideMount",
              "Cannot create a folder outside a mounted directory",
            ),
          );
        }
        const path = await makeDiskDirectory(parent.directory, name);
        if (path === null) {
          throw new Error(
            i18n.t(
              "filesPage.error.diskFoldersUnsupported",
              "This build cannot create folders on disk",
            ),
          );
        }
        const record = diskSubfolderRecord(path, name, parent.id);
        if (mountedRef.current) {
          setDiskSubfolders((prev) => {
            const next = new Map(prev);
            const siblings = (next.get(parent.id) ?? []).filter(
              (f) => f.id !== record.id,
            );
            next.set(parent.id, [...siblings, record]);
            return next;
          });
          setError(null);
        }
        bumpFolderRevision();
        return record;
      }
      if (effectiveKind === "virtual") {
        const record = await virtualFolderStorage.createFolder(
          name,
          parentFolderId,
        );
        if (mountedRef.current) {
          setFolders((prev) => [...prev, record]);
          setError(null);
        }
        bumpFolderRevision();
        return record;
      }
      throw new Error(`Unsupported folder kind: ${effectiveKind satisfies never}`);
    },
    [currentFolderId, requireKind, bumpFolderRevision, foldersById],
  );

  /** Apply a mutated record to state; the store already has it. */
  const applyOwnedRecord = useCallback(
    (record: FolderRecord | null): FolderRecord | null => {
      if (record !== null && mountedRef.current) {
        setFolders((prev) =>
          prev.map((f) => (f.id === record.id ? record : f)),
        );
        setError(null);
      }
      bumpFolderRevision();
      return record;
    },
    [bumpFolderRevision],
  );

  const renameFolder = useCallback(
    async (id: FolderId, name: string) => {
      const kind = requireKind(id);
      if (kind === "local") {
        throw new Error("A local folder takes its name from its directory");
      }
      return applyOwnedRecord(
        await virtualFolderStorage.updateFolder(id, { name }),
      );
    },
    [applyOwnedRecord, requireKind],
  );

  const moveFolder = useCallback(
    async (id: FolderId, newParentId: FolderId | null) => {
      const kind = requireKind(id);
      if (newParentId !== null && requireKind(newParentId) !== kind) {
        throw new Error(
          i18n.t(
            "filesPage.error.moveAcrossKinds",
            "Folders can only move within their own kind",
          ),
        );
      }
      if (kind === "local") {
        throw new Error(
          i18n.t(
            "filesPage.error.moveLocalFolder",
            "A local folder sits where its directory sits",
          ),
        );
      }
      return applyOwnedRecord(
        await virtualFolderStorage.moveFolder(id, newParentId),
      );
    },
    [applyOwnedRecord, requireKind],
  );

  const updateFolderAppearance = useCallback(
    async (
      id: FolderId,
      appearance: { color?: string; icon?: string | null },
    ) => {
      const kind = requireKind(id);
      if (kind === "local") {
        throw new Error(
          i18n.t(
            "filesPage.error.recolourLocalFolder",
            "Local folders cannot be recoloured yet",
          ),
        );
      }
      // Only the fields the picker sent: it sends one key per interaction, and the
      // store's spread persists an explicit undefined, so passing both would erase
      // the one the user did not touch. icon: null clears the icon, deliberately.
      const updates: { color?: string; icon?: string } = {};
      if (appearance.color !== undefined) updates.color = appearance.color;
      if (appearance.icon !== undefined) {
        updates.icon = appearance.icon ?? undefined;
      }
      return applyOwnedRecord(
        await virtualFolderStorage.updateFolder(id, updates),
      );
    },
    [applyOwnedRecord, requireKind],
  );

  const deleteFolder = useCallback(
    async (id: FolderId): Promise<FolderId[]> => {
      const kind = requireKind(id);
      if (kind === "local") {
        if (isDiskFolderId(id)) {
          throw new Error(
            i18n.t(
              "filesPage.error.removeDiskSubfolder",
              "Subfolders of a mounted directory are removed on disk",
            ),
          );
        }
        // Removes the record and nothing else; the directory is the user's.
        await localFolderStorage.removeFolder(id);
        if (mountedRef.current) {
          setError(null);
          setFolders((prev) => prev.filter((f) => f.id !== id));
          if (currentFolderId === id) {
            setCurrentFolderId(ROOT_FOLDER_ID);
          }
        }
        bumpFolderRevision();
        return [id];
      }
      // Subtree delete, strand-reset, detach files.
      const removed = await virtualFolderStorage.deleteFolder(id);
      const removedSet = new Set(removed);
      if (mountedRef.current) {
        setError(null);
        setFolders((prev) => prev.filter((f) => !removedSet.has(f.id)));
        if (
          currentFolderId &&
          shouldStrandedReset(currentFolderId, removedSet, folders)
        ) {
          setCurrentFolderId(ROOT_FOLDER_ID);
        }
      }
      bumpFolderRevision();
      await clearFolderForFiles(removed).catch((e) =>
        console.warn("[FolderContext] virtual folder file cleanup", e),
      );
      return removed;
    },
    [
      bumpFolderRevision,
      clearFolderForFiles,
      currentFolderId,
      folders,
      requireKind,
    ],
  );

  const mountLocalFolder = useCallback(
    async (directory: string, name: string): Promise<FolderRecord> => {
      const record = await localFolderStorage.mountDirectory(directory, name);
      if (mountedRef.current) {
        setError(null);
        // Idempotent mount can hand back a record that's already listed.
        setFolders((prev) =>
          prev.some((f) => f.id === record.id) ? prev : [...prev, record],
        );
      }
      bumpFolderRevision();
      return record;
    },
    [bumpFolderRevision],
  );

  const registerDiskSubfolders = useCallback(
    (parentId: FolderId, records: FolderRecord[]) => {
      setDiskSubfolders((prev) => {
        const before = prev.get(parentId) ?? [];
        const same =
          before.length === records.length &&
          before.every(
            (f, i) => f.id === records[i]?.id && f.name === records[i]?.name,
          );
        if (same) return prev;
        const next = new Map(prev);
        next.set(parentId, records);
        return next;
      });
    },
    [],
  );

  const resolveDiskFolder = useCallback(
    (id: FolderId): boolean => {
      const path = diskFolderPath(id);
      if (path === null) return false;
      const pathKey = directoryKey(path);
      // The deepest mount containing the path: nested mounts give a shorter chain.
      let mount: FolderRecord | null = null;
      let mountKeyLength = -1;
      for (const folder of storedFolders) {
        if (folderKind(folder) !== "local" || !folder.directory) continue;
        const key = directoryKey(folder.directory);
        const prefix = key.endsWith("/") ? key : `${key}/`;
        if (pathKey.startsWith(prefix) && key.length > mountKeyLength) {
          mount = folder;
          mountKeyLength = key.length;
        }
      }
      if (!mount?.directory) return false;
      // Rebuild every level between the mount and the path, each as a child
      // of the one above, so breadcrumbs and the tree have the whole chain.
      const sep = path.includes("\\") ? "\\" : "/";
      const mountDir = mount.directory.replace(/[\\/]+$/, "");
      const rest = path
        .slice(mountDir.length)
        .split(/[\\/]+/)
        .filter(Boolean);
      const additions: Array<[FolderId, FolderRecord]> = [];
      let parentId: FolderId = mount.id;
      let current = mountDir;
      for (const segment of rest) {
        current = `${current}${sep}${segment}`;
        const record = diskSubfolderRecord(current, segment, parentId);
        additions.push([parentId, record]);
        parentId = record.id;
      }
      // The rebuilt chain has to end at the id asked for: a path that normalises to
      // a different one registers nothing the caller can find, leaving it to ask
      // again on every folder change.
      if (parentId !== id) return false;
      setDiskSubfolders((prev) => {
        let next: typeof prev | null = null;
        for (const [parent, record] of additions) {
          const siblings = (next ?? prev).get(parent) ?? [];
          if (siblings.some((f) => f.id === record.id)) continue;
          next = next ?? new Map(prev);
          next.set(parent, [...siblings, record]);
        }
        // Unchanged has to mean unchanged: a fresh Map rebuilds `folders`, which
        // re-runs the effects that resolve a path - straight back into here.
        return next ?? prev;
      });
      return true;
    },
    [storedFolders],
  );

  const value = useMemo<FolderContextValue>(
    () => ({
      folders,
      foldersById,
      tree,
      loading,
      error,
      setError,
      currentFolderId,
      setCurrentFolderId,
      breadcrumbs,
      refresh,
      createFolder,
      mountLocalFolder,
      registerDiskSubfolders,
      resolveDiskFolder,
      renameFolder,
      moveFolder,
      updateFolderAppearance,
      deleteFolder,
      getChildFolderIds,
      isDescendant,
    }),
    [
      folders,
      foldersById,
      tree,
      loading,
      error,
      currentFolderId,
      breadcrumbs,
      refresh,
      createFolder,
      mountLocalFolder,
      registerDiskSubfolders,
      resolveDiskFolder,
      renameFolder,
      moveFolder,
      updateFolderAppearance,
      deleteFolder,
      getChildFolderIds,
      isDescendant,
    ],
  );

  return (
    <FolderContext.Provider value={value}>{children}</FolderContext.Provider>
  );
}

export function useFolders(): FolderContextValue {
  const ctx = useContext(FolderContext);
  if (!ctx) {
    throw new Error("useFolders must be used within a FolderProvider");
  }
  return ctx;
}

/** Optional version - returns null when used outside the provider. */
export function useOptionalFolders(): FolderContextValue | null {
  return useContext(FolderContext);
}
