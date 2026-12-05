import React from "react";
import { describe, expect, test, vi, beforeEach } from "vitest";
import { render, waitFor, act } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import { FolderProvider, useFolders } from "@editor/contexts/FolderContext";
import { diskFolderId, FolderId, FolderRecord } from "@editor/types/folder";

// The virtual store has its own suite; here it only needs to exist and be empty.
vi.mock("@editor/services/virtualFolderStorage", () => ({
  virtualFolderStorage: {
    getAllFolders: vi.fn(() => Promise.resolve([])),
    createFolder: vi.fn(),
    updateFolder: vi.fn(),
    moveFolder: vi.fn(),
    deleteFolder: vi.fn(() => Promise.resolve([])),
  },
}));

// `directoryKey` is a pure path normaliser that FolderContext imports from here, so
// the mock keeps the real one - the disk-folder tests depend on its exact answers.
const { mockLocal } = vi.hoisted(() => ({
  mockLocal: { folders: [] as unknown[] },
}));
vi.mock("@editor/services/localFolderStorage", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("@editor/services/localFolderStorage")
    >();
  return {
    directoryKey: actual.directoryKey,
    localFolderStorage: {
      getAllFolders: vi.fn(() => Promise.resolve([...mockLocal.folders])),
      mountDirectory: vi.fn(),
      removeFolder: vi.fn(() => Promise.resolve()),
    },
  };
});

vi.mock("@editor/contexts/IndexedDBContext", () => ({
  useIndexedDB: () => ({
    clearFolderForFiles: vi.fn().mockResolvedValue(undefined),
  }),
}));

/**
 * A mounted directory's subfolders are synthesised from the path rather than stored,
 * so `resolveDiskFolder` is a setState reached from an effect that re-runs on every
 * folder change. It has to be a no-op the second time or the pair spins until React
 * gives up with "Maximum update depth exceeded".
 */
describe("FolderContext disk subfolder resolution", () => {
  const MOUNT_DIR = "C:\\Users\\test\\Docs";

  function mountRecord(): FolderRecord {
    return {
      id: diskFolderId(MOUNT_DIR),
      kind: "local",
      name: "Docs",
      parentFolderId: null,
      directory: MOUNT_DIR,
      createdAt: 0,
      updatedAt: 0,
    };
  }

  type DiskProbeApi = {
    resolveDiskFolder: (id: FolderId) => boolean;
    knows: (id: FolderId) => boolean;
  };

  let renders = 0;

  function DiskProbe(props: { onReady: (api: DiskProbeApi) => void }) {
    const f = useFolders();
    renders += 1;
    React.useEffect(() => {
      props.onReady({
        resolveDiskFolder: f.resolveDiskFolder,
        knows: (id) => f.foldersById.has(id),
      });
    }, [f, props]);
    return <div data-testid="count">{f.folders.length}</div>;
  }

  async function setupWithMount(): Promise<{ current: DiskProbeApi }> {
    mockLocal.folders = [mountRecord()];
    const apiRef: { current: DiskProbeApi | null } = { current: null };
    render(
      <MemoryRouter>
        <FolderProvider>
          <DiskProbe onReady={(api) => (apiRef.current = api)} />
        </FolderProvider>
      </MemoryRouter>,
    );
    await waitFor(() =>
      expect(apiRef.current?.knows(diskFolderId(MOUNT_DIR))).toBe(true),
    );
    if (!apiRef.current) throw new Error("DiskProbe never reported ready");
    return apiRef as { current: DiskProbeApi };
  }

  beforeEach(() => {
    mockLocal.folders = [];
    renders = 0;
  });

  test("resolving the same subdirectory twice renders once", async () => {
    const api = await setupWithMount();
    const childId = diskFolderId(`${MOUNT_DIR}\\Invoices`);

    await act(async () => {
      expect(api.current.resolveDiskFolder(childId)).toBe(true);
    });
    await waitFor(() => expect(api.current.knows(childId)).toBe(true));

    const settled = renders;
    await act(async () => {
      expect(api.current.resolveDiskFolder(childId)).toBe(true);
    });
    expect(renders).toBe(settled);
  });

  test("a path that rebuilds to a different id is refused, not registered", async () => {
    const api = await setupWithMount();
    // Trailing separator: the id encodes the path verbatim, so the chain rebuilt
    // from its segments can never carry this id.
    const trailing = diskFolderId(`${MOUNT_DIR}\\Invoices\\`);

    await act(async () => {
      expect(api.current.resolveDiskFolder(trailing)).toBe(false);
    });
    expect(api.current.knows(trailing)).toBe(false);
  });
});
