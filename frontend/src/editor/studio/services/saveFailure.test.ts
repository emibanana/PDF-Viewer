import { describe, expect, it } from "vitest";
import { SaveFileError, describeSaveFailure, toSaveFileError } from "./saveFailure";

describe("toSaveFileError", () => {
  it("reads the typed error from the Rust writer", () => {
    const error = toSaveFileError({ kind: "inUse", osCode: 5, detail: "Access is denied. (os error 5)" }, "C:\\plans\\a.pdf");
    expect(error).toBeInstanceOf(SaveFileError);
    expect(error.kind).toBe("inUse");
    expect(error.osCode).toBe(5);
    expect(error.path).toBe("C:\\plans\\a.pdf");
    expect(error.message).toBe("Access is denied. (os error 5)");
  });

  it("keeps anything else as an unclassified failure with its message", () => {
    expect(toSaveFileError(new Error("boom"), "a.pdf")).toMatchObject({ kind: "other", message: "boom", osCode: null });
    expect(toSaveFileError("plain text", "a.pdf")).toMatchObject({ kind: "other", message: "plain text" });
    expect(toSaveFileError({ kind: "spiral" }, "a.pdf").kind).toBe("other");
  });
});

describe("describeSaveFailure", () => {
  it("names the cause, the file and the folder for a file held by another program", () => {
    const description = describeSaveFailure(
      new SaveFileError("inUse", "C:\\Jobs\\Gymea Bay\\takeoff.pdf", "Access is denied. (os error 5)", 5),
      "fallback.pdf",
    );
    expect(description.kind).toBe("inUse");
    expect(description.title.fallback).toBe("The file is open in another program");
    expect(description.fileName).toBe("takeoff.pdf");
    expect(description.folder).toBe("C:\\Jobs\\Gymea Bay");
    expect(description.reason.vars).toEqual({ name: "takeoff.pdf", folder: "C:\\Jobs\\Gymea Bay" });
    expect(description.system).toBe("Access is denied. (os error 5)");
    expect(description.osCode).toBe(5);
  });

  it("covers every kind with its own title, reason and label", () => {
    const kinds = ["inUse", "readOnly", "permissionDenied", "folderMissing", "diskFull", "pathTooLong", "networkUnavailable", "other"] as const;
    const titles = new Set<string>();
    for (const kind of kinds) {
      const description = describeSaveFailure(new SaveFileError(kind, "C:\\a\\b.pdf", ""), "b.pdf");
      expect(description.title.key).toBe(`saveError.${kind}.title`);
      expect(description.reason.key).toBe(`saveError.${kind}.reason`);
      expect(description.name.key).toBe(`saveError.${kind}.name`);
      titles.add(description.title.fallback);
    }
    expect(titles.size).toBe(kinds.length);
  });

  it("falls back to the workspace name for an error that carries no path", () => {
    const description = describeSaveFailure(new Error("policy failed"), "plan.pdf");
    expect(description).toMatchObject({ kind: "other", fileName: "plan.pdf", folder: null, system: "policy failed", osCode: null });
  });
});
