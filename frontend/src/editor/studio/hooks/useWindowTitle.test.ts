import { describe, expect, it } from "vitest";
import { windowTitleFor } from "./useWindowTitle";

describe("windowTitleFor", () => {
  it("names the app when no file is open", () => {
    expect(windowTitleFor(undefined, false)).toBe("PDF Viewer");
  });

  it("puts the file first and marks unsaved changes", () => {
    expect(windowTitleFor("a.pdf", false)).toBe("a.pdf - PDF Viewer");
    expect(windowTitleFor("a.pdf", true)).toBe("\u25CF a.pdf - PDF Viewer");
  });
});
