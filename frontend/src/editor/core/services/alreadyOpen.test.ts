import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  setAlreadyOpenPrompt,
  setRevealElsewhere,
  useAlreadyOpenPrompt,
  withoutAlreadyOpen,
} from "@editor/services/alreadyOpen";
import { pendingFilePathMappings } from "@editor/services/pendingFilePathMappings";
import { createQuickKey } from "@editor/types/fileContext";
import type { StirlingFileStub } from "@editor/types/fileContext";

const file = (name: string, path?: string) => {
  const made = new File(["x"], name, { lastModified: 1 });
  if (path) pendingFilePathMappings.set(made, path);
  return made;
};

const open = {
  id: "open-1",
  localFilePath: "C:\\Docs\\Plan.pdf",
  quickKey: createQuickKey(file("Plan.pdf")),
} as unknown as StirlingFileStub;

const prompted = () => {
  const { result, unmount } = renderHook(() => useAlreadyOpenPrompt());
  unmount();
  return result.current;
};

afterEach(() => {
  setAlreadyOpenPrompt(null);
  setRevealElsewhere(async () => false);
});

describe("withoutAlreadyOpen", () => {
  it("prompts for a path already open here, however it is spelled", async () => {
    const again = file("Plan.pdf", "c:/docs/plan.pdf");
    expect(await withoutAlreadyOpen([again], [open])).toEqual([]);
    expect(prompted()).toBe("open-1");
  });

  it("keeps a same-named file from another folder", async () => {
    const other = file("Plan.pdf", "C:\\Other\\Plan.pdf");
    expect(await withoutAlreadyOpen([other], [open])).toEqual([other]);
    expect(prompted()).toBeNull();
  });

  it("matches bytes without a path by their quick key", async () => {
    expect(await withoutAlreadyOpen([file("Plan.pdf")], [open])).toEqual([]);
    expect(prompted()).toBe("open-1");
  });

  it("opens the new files of a batch without asking", async () => {
    const fresh = file("New.pdf", "C:\\Docs\\New.pdf");
    const again = file("Plan.pdf", "C:\\Docs\\Plan.pdf");
    expect(await withoutAlreadyOpen([again, fresh], [open])).toEqual([fresh]);
    expect(prompted()).toBeNull();
  });

  it("leaves a file another window has to that window", async () => {
    setRevealElsewhere(async () => true);
    const there = file("New.pdf", "C:\\Docs\\New.pdf");
    expect(await withoutAlreadyOpen([there], [open])).toEqual([]);
    expect(prompted()).toBeNull();
  });
});
