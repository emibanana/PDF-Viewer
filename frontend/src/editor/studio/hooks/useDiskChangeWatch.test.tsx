// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  stubs: [] as { id: string; name: string; localFilePath?: string; isDirty?: boolean }[],
  reconcileOpenFiles: vi.fn(),
  checkDiskFile: vi.fn(),
  askDiskChange: vi.fn(),
  hasUnsavedWork: vi.fn(() => false),
  alert: vi.fn(),
  reloaded: [] as string[],
}));

// Only the file context is provided: this hook mounts above the viewer, and asking for the
// viewer's context here would throw in the real app.
vi.mock("../../core/contexts/FileContext", () => ({
  useAllFiles: () => ({ fileStubs: mocks.stubs }),
  useFileActions: () => ({ actions: { reconcileOpenFiles: mocks.reconcileOpenFiles } }),
}));
vi.mock("../../core/components/toast", () => ({ alert: mocks.alert }));
vi.mock("../services/tauriFiles", () => ({ isTauriRuntime: () => true }));
vi.mock("../services/diskWatch", () => ({ checkDiskFile: mocks.checkDiskFile, pruneDiskWatch: vi.fn() }));
vi.mock("../services/diskChangePrompt", () => ({ askDiskChange: mocks.askDiskChange }));
vi.mock("../../core/services/unsavedWork", () => ({ hasUnsavedWork: mocks.hasUnsavedWork }));
vi.mock("../contexts/file/storedFileReconciler", () => ({
  discardEditsAt: vi.fn(),
  takeReloadedNames: () => mocks.reloaded.splice(0),
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (_key: string, fallback: string, vars?: { name?: string }) => fallback.replace("{{name}}", vars?.name ?? "") }),
}));

import { useDiskChangeWatch } from "./useDiskChangeWatch";

const POLL = 2000;

async function tick() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(POLL);
  });
}

describe("useDiskChangeWatch", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mocks.stubs.splice(0, mocks.stubs.length, { id: "a", name: "a.pdf", localFilePath: "C:/a.pdf" });
    mocks.checkDiskFile.mockReset().mockResolvedValue("idle");
    mocks.reconcileOpenFiles.mockReset().mockImplementation(async () => {
      mocks.reloaded.push("a.pdf");
    });
    mocks.askDiskChange.mockReset();
    mocks.hasUnsavedWork.mockReset().mockReturnValue(false);
    mocks.alert.mockReset();
    mocks.reloaded.length = 0;
  });
  afterEach(() => vi.useRealTimers());

  it("mounts without a viewer provider and leaves unchanged files alone", async () => {
    renderHook(() => useDiskChangeWatch());
    await tick();
    expect(mocks.checkDiskFile).toHaveBeenCalledWith("C:/a.pdf");
    expect(mocks.reconcileOpenFiles).not.toHaveBeenCalled();
  });

  it("reloads a clean file that changed and says so", async () => {
    mocks.checkDiskFile.mockResolvedValue("changed");
    renderHook(() => useDiskChangeWatch());
    await tick();
    expect(mocks.askDiskChange).not.toHaveBeenCalled();
    expect(mocks.reconcileOpenFiles).toHaveBeenCalledWith(["C:/a.pdf"]);
    expect(mocks.alert).toHaveBeenCalledWith(expect.objectContaining({ title: "Reloaded a.pdf from disk" }));
  });

  it("stays quiet when nothing was reloaded", async () => {
    mocks.checkDiskFile.mockResolvedValue("changed");
    mocks.reconcileOpenFiles.mockResolvedValue(undefined);
    renderHook(() => useDiskChangeWatch());
    await tick();
    expect(mocks.alert).not.toHaveBeenCalled();
  });

  it("asks first when there are unsaved edits, and keeps them on request", async () => {
    mocks.checkDiskFile.mockResolvedValue("changed");
    mocks.hasUnsavedWork.mockReturnValue(true);
    mocks.askDiskChange.mockResolvedValue("keep");
    renderHook(() => useDiskChangeWatch());
    await tick();
    expect(mocks.askDiskChange).toHaveBeenCalledWith("a.pdf");
    expect(mocks.reconcileOpenFiles).not.toHaveBeenCalled();
  });

  it("reloads over unsaved edits when the user chooses to", async () => {
    mocks.checkDiskFile.mockResolvedValue("changed");
    mocks.stubs[0].isDirty = true;
    mocks.askDiskChange.mockResolvedValue("reload");
    renderHook(() => useDiskChangeWatch());
    await tick();
    expect(mocks.reconcileOpenFiles).toHaveBeenCalledTimes(1);
  });
});
