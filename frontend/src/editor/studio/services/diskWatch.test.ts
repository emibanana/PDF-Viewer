import { beforeEach, describe, expect, it } from "vitest";
import type { ScratchState } from "@editor/services/externalEditWatch";
import { checkDiskFile, pruneDiskWatch, rebaselineDiskFile, resetDiskWatch } from "./diskWatch";

const present = (modifiedMs: number, size = 10): ScratchState => ({ availability: "present", size, modifiedMs });
const reader = (state: () => ScratchState) => async () => state();

describe("checkDiskFile", () => {
  beforeEach(resetDiskWatch);

  it("only records the file on the first poll", async () => {
    expect(await checkDiskFile("C:/a.pdf", reader(() => present(1)))).toBe("idle");
  });

  it("reports a change once it has held for two polls, then goes quiet", async () => {
    let state = present(1);
    const read = reader(() => state);
    await checkDiskFile("C:/a.pdf", read);
    state = present(2);
    expect(await checkDiskFile("C:/a.pdf", read)).toBe("idle");
    expect(await checkDiskFile("C:/a.pdf", read)).toBe("changed");
    expect(await checkDiskFile("C:/a.pdf", read)).toBe("idle");
  });

  it("waits out a file that is still being written", async () => {
    let state = present(1);
    const read = reader(() => state);
    await checkDiskFile("C:/a.pdf", read);
    for (const modifiedMs of [2, 3, 4]) {
      state = present(modifiedMs);
      expect(await checkDiskFile("C:/a.pdf", read)).toBe("idle");
    }
  });

  it("does not report the app's own write", async () => {
    let state = present(1);
    const read = reader(() => state);
    await checkDiskFile("C:/a.pdf", read);
    state = present(2);
    rebaselineDiskFile("C:/A.pdf");
    expect(await checkDiskFile("C:/a.pdf", read)).toBe("idle");
    expect(await checkDiskFile("C:/a.pdf", read)).toBe("idle");
    expect(await checkDiskFile("C:/a.pdf", read)).toBe("idle");
  });

  it("drops a read that began before a rebaseline", async () => {
    let state = present(1);
    await checkDiskFile("C:/a.pdf", reader(() => state));
    state = present(2);
    const slow = async () => {
      const seen = state;
      rebaselineDiskFile("C:/a.pdf");
      return seen;
    };
    expect(await checkDiskFile("C:/a.pdf", slow)).toBe("idle");
    state = present(2);
    expect(await checkDiskFile("C:/a.pdf", reader(() => state))).toBe("idle");
  });

  it("judges a reopened file afresh once it was pruned", async () => {
    let state = present(1);
    const read = reader(() => state);
    await checkDiskFile("C:/a.pdf", read);
    pruneDiskWatch(new Set());
    state = present(2);
    expect(await checkDiskFile("C:/a.pdf", read)).toBe("idle");
    expect(await checkDiskFile("C:/a.pdf", read)).toBe("idle");
    expect(await checkDiskFile("C:/a.pdf", read)).toBe("idle");
  });

  it("keeps the baseline of paths that stay open", async () => {
    let state = present(1);
    const read = reader(() => state);
    await checkDiskFile("C:/a.pdf", read);
    pruneDiskWatch(new Set(["c:/A.pdf"]));
    state = present(2);
    await checkDiskFile("C:/a.pdf", read);
    expect(await checkDiskFile("C:/a.pdf", read)).toBe("changed");
  });

  it("ignores a file that is gone or unreadable", async () => {
    expect(await checkDiskFile("C:/gone.pdf", reader(() => ({ availability: "gone" })))).toBe("idle");
    expect(await checkDiskFile("C:/x.pdf", () => Promise.reject(new Error("no")))).toBe("idle");
  });
});
