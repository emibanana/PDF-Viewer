import { renderHook } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { useSaveStoredFile } from "@editor/hooks/useSaveStoredFile";
import type { StirlingFileStub } from "@editor/types/fileContext";
import type { FileId } from "@editor/types/file";

const mocks = vi.hoisted(() => ({
  alert: vi.fn(),
  download: vi.fn(),
  updateStub: vi.fn(),
  enforce: vi.fn(async (files: File[]) => files),
  getStirlingFile: vi.fn(async (): Promise<File | null> => null),
}));

vi.mock("@editor/components/toast", () => ({ alert: mocks.alert }));
vi.mock("@editor/contexts/FileContext", () => ({
  useFileActions: () => ({
    actions: { updateStirlingFileStub: mocks.updateStub },
  }),
}));
vi.mock("@editor/services/downloadService", () => ({
  downloadFile: mocks.download,
}));
vi.mock("@editor/services/fileStorage", () => ({
  fileStorage: { getStirlingFile: mocks.getStirlingFile },
}));
vi.mock("@editor/services/policyExport", () => ({
  enforceExportPolicies: mocks.enforce,
}));

const pdf = () => new File(["%PDF"], "old-name.pdf");
const stub = (extra: Partial<StirlingFileStub> = {}): StirlingFileStub =>
  ({ id: "f1" as FileId, name: "Report.pdf", ...extra }) as StirlingFileStub;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.download.mockResolvedValue({ savedPath: "C:/docs/Report.pdf" });
});

it("saves a disk file in place and marks it clean", async () => {
  const { result } = renderHook(() => useSaveStoredFile());
  const file = pdf();
  const outcome = await result.current.saveStoredFile(
    stub({ localFilePath: "C:/docs/Report.pdf", isDirty: true }),
    file,
  );
  expect(outcome).toBe("saved");
  expect(mocks.enforce).toHaveBeenCalledWith([file], ["f1"]);
  expect(mocks.download).toHaveBeenCalledWith(
    expect.objectContaining({
      filename: "Report.pdf",
      localPath: "C:/docs/Report.pdf",
    }),
  );
  expect(mocks.updateStub).toHaveBeenCalledWith("f1", {
    localFilePath: "C:/docs/Report.pdf",
    isDirty: false,
  });
});

it("a local copy never changes the file's disk link", async () => {
  const { result } = renderHook(() => useSaveStoredFile());
  await result.current.saveLocalCopy(
    stub({ localFilePath: "C:/docs/Report.pdf" }),
    pdf(),
  );
  expect(mocks.download).toHaveBeenCalledWith(
    expect.objectContaining({ localPath: undefined }),
  );
  expect(mocks.updateStub).not.toHaveBeenCalled();
});

it("reports a cancelled Save As", async () => {
  mocks.download.mockResolvedValue({ cancelled: true });
  const { result } = renderHook(() => useSaveStoredFile());
  expect(await result.current.saveStoredFile(stub(), pdf())).toBe("cancelled");
});

it("reports a missing file instead of saving nothing", async () => {
  const { result } = renderHook(() => useSaveStoredFile());
  expect(await result.current.saveStoredFile(stub())).toBe("failed");
  expect(mocks.alert).toHaveBeenCalledWith(
    expect.objectContaining({ alertType: "error" }),
  );
});

it("reports a storage error as a failed save", async () => {
  mocks.getStirlingFile.mockRejectedValueOnce(new Error("IndexedDB closed"));
  const { result } = renderHook(() => useSaveStoredFile());
  expect(await result.current.saveStoredFile(stub())).toBe("failed");
  expect(mocks.alert).toHaveBeenCalled();
});

it("counts unsaved disk edits", () => {
  const { result } = renderHook(() => useSaveStoredFile());
  expect(
    result.current.isUnsaved(stub({ isDirty: true, localFilePath: "C:/a" })),
  ).toBe(true);
  expect(result.current.isUnsaved(stub({ isDirty: true }))).toBe(false);
});

it("does not run export policies again on a file that already had them", async () => {
  const { result } = renderHook(() => useSaveStoredFile());
  const file = pdf();
  const outcome = await result.current.saveStoredFile(
    stub({ localFilePath: "C:/docs/Report.pdf", isDirty: true }),
    file,
    { policiesEnforced: true },
  );
  expect(outcome).toBe("saved");
  expect(mocks.enforce).not.toHaveBeenCalled();
  expect(mocks.download).toHaveBeenCalledWith(
    expect.objectContaining({ data: file }),
  );
});

it("does nothing when the file's disk copy already holds this version", async () => {
  const { result } = renderHook(() => useSaveStoredFile());
  const outcome = await result.current.saveStoredFile(
    stub({ localFilePath: "C:/docs/Report.pdf", isDirty: false }),
    pdf(),
  );
  expect(outcome).toBe("saved");
  expect(mocks.download).not.toHaveBeenCalled();
  expect(mocks.updateStub).not.toHaveBeenCalled();
});

it("writes over a disk copy that changed under the file, even with nothing unsaved", async () => {
  const { result } = renderHook(() => useSaveStoredFile());
  const outcome = await result.current.saveStoredFile(
    stub({
      localFilePath: "C:/docs/Report.pdf",
      isDirty: false,
      diskConflictAt: 1_700_000_000_000,
    }),
    pdf(),
  );
  expect(outcome).toBe("saved");
  expect(mocks.download).toHaveBeenCalledWith(
    expect.objectContaining({ localPath: "C:/docs/Report.pdf" }),
  );
});
