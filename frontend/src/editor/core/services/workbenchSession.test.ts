import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  originalIdOf,
  readWorkbenchSession,
  writeWorkbenchSession,
  saveEditorReturnPath,
  takeEditorReturnPath,
  isSeedableView,
  clearWorkbenchSession,
} from "@editor/services/workbenchSession";
import type { StirlingFileStub } from "@editor/types/fileContext";

const SESSION_KEY = "stirling.workbench.session";

beforeEach(() => {
  sessionStorage.clear();
});

describe("workbench session record", () => {
  it("round-trips the open files and selection", () => {
    writeWorkbenchSession({ fileIds: ["a", "b"], selectedFileIds: ["b"] });
    expect(readWorkbenchSession()).toMatchObject({
      fileIds: ["a", "b"],
      selectedFileIds: ["b"],
    });
  });

  it("returns null when nothing was recorded", () => {
    expect(readWorkbenchSession()).toBeNull();
  });

  it("rejects a malformed record instead of throwing", () => {
    sessionStorage.setItem(SESSION_KEY, "not json");
    expect(readWorkbenchSession()).toBeNull();
    sessionStorage.setItem(
      SESSION_KEY,
      JSON.stringify({ v: 3, fileIds: "nope" }),
    );
    expect(readWorkbenchSession()).toBeNull();
  });

  it("drops non-string ids and defaults a missing selection", () => {
    sessionStorage.setItem(
      SESSION_KEY,
      JSON.stringify({ v: 3, fileIds: ["a", 7, null, "b"] }),
    );
    expect(readWorkbenchSession()).toMatchObject({
      fileIds: ["a", "b"],
      selectedFileIds: [],
    });
  });
});

describe("editor return path", () => {
  it("captures the live address bar and is consumed by the first take", () => {
    // The editor writes its tool route via raw history.pushState, so the save
    // must read window.location, not a lagging router location.
    window.history.pushState({}, "", "/compress?x=1");
    saveEditorReturnPath();
    expect(takeEditorReturnPath()).toBe("/compress?x=1");
    expect(takeEditorReturnPath()).toBeNull();
    window.history.pushState({}, "", "/");
  });
});

describe("originalIdOf", () => {
  it("prefers the original id and falls back to the file id", () => {
    expect(
      originalIdOf({ id: "v3", originalFileId: "root" } as StirlingFileStub),
    ).toBe("root");
    expect(
      originalIdOf({ id: "v1", originalFileId: "" } as StirlingFileStub),
    ).toBe("v1");
  });
});

describe("record hygiene", () => {
  it("discards a record written by an older schema", () => {
    // No version stamp: a shape this build no longer understands.
    sessionStorage.setItem(
      SESSION_KEY,
      JSON.stringify({ fileIds: ["a"], selectedFileIds: [] }),
    );
    expect(readWorkbenchSession()).toBeNull();

    sessionStorage.setItem(
      SESSION_KEY,
      JSON.stringify({ v: 2, fileIds: ["a"], selectedFileIds: [] }),
    );
    expect(readWorkbenchSession()).toBeNull();
  });

  it("drops the previous record when a write fails, rather than leaving it stale", () => {
    writeWorkbenchSession({ fileIds: ["old"], selectedFileIds: [] });
    const setItem = vi
      .spyOn(Object.getPrototypeOf(sessionStorage), "setItem")
      .mockImplementation(() => {
        throw new Error("QuotaExceededError");
      });

    writeWorkbenchSession({ fileIds: ["new"], selectedFileIds: [] });
    expect(setItem).toHaveBeenCalledOnce();
    setItem.mockRestore();

    // Better to restore nothing than to restore a workbench the user has moved on from.
    expect(readWorkbenchSession()).toBeNull();
  });

  it("clears on request", () => {
    writeWorkbenchSession({ fileIds: ["a"], selectedFileIds: [] });
    clearWorkbenchSession();
    expect(readWorkbenchSession()).toBeNull();
  });
});

describe("views the restore may reopen", () => {
  it("accepts the workbench views a session can land on", () => {
    expect(isSeedableView("viewer")).toBe(true);
    expect(isSeedableView("pageEditor")).toBe(true);
  });

  it("leaves path-seeded and tool-owned views alone", () => {
    // The library arrives with the path that names the folder; custom views belong to a tool.
    expect(isSeedableView("myFiles")).toBe(false);
    expect(isSeedableView("custom:compare")).toBe(false);
    expect(isSeedableView(undefined)).toBe(false);
  });
});
