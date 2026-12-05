import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useFileManager } from "@editor/hooks/useFileManager";
import apiClient from "@editor/services/apiClient";

vi.mock("@editor/services/apiClient", () => ({
  default: { get: vi.fn() },
}));
vi.mock("@editor/contexts/IndexedDBContext", () => ({
  useIndexedDB: () => ({}),
}));
vi.mock("@editor/services/fileStorage", () => ({
  fileStorage: { getLeafStirlingFileStubs: vi.fn(async () => []) },
}));
vi.mock("@editor/services/pruneMissingRecentFiles", () => ({
  pruneMissingRecentFiles: vi.fn(async (stubs: unknown[]) => stubs),
}));
vi.mock("@editor/hooks/useDiskLinkReconcile", () => ({
  useDiskLinkReconcile: () => ({
    openFileIdsRef: { current: [] },
    onOpenFilesDetached: vi.fn(),
  }),
}));

const mockGet = vi.mocked(apiClient.get);

describe("useFileManager", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("loads recent files from local storage without calling any server", async () => {
    const { result } = renderHook(() => useFileManager());

    await act(async () => {
      await result.current.loadRecentFiles();
    });

    expect(mockGet).not.toHaveBeenCalled();
  });
});
