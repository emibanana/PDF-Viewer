import { beforeEach, describe, expect, it, vi } from "vitest";
import type { StirlingFileStub } from "@editor/types/fileContext";

const readPathAsFile = vi.hoisted(() => vi.fn());
const storeStirlingFile = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock("../../services/tauriFiles", () => ({ readPathAsFile }));
vi.mock("../../../core/services/fileStorage", () => ({ fileStorage: { storeStirlingFile } }));

import { discardEditsAt, reconcileOpenFiles } from "./storedFileReconciler";

const stub = (id: string, localFilePath: string | undefined, isDirty = false) =>
  ({ id, name: `${id}.pdf`, localFilePath, isDirty }) as unknown as StirlingFileStub;

function portFor(stubs: StirlingFileStub[]) {
  return {
    getStub: vi.fn(),
    listStubs: () => stubs,
    putFile: vi.fn(),
    updateStub: vi.fn(),
    dropFile: vi.fn(),
    reprocessFile: vi.fn(),
  };
}

describe("reconcileOpenFiles", () => {
  beforeEach(() => {
    readPathAsFile.mockReset().mockResolvedValue(new File(["new"], "a.pdf", { type: "application/pdf", lastModified: 42 }));
    storeStirlingFile.mockClear();
  });

  it("swaps the bytes of an open file in place and re-derives its pages", async () => {
    const port = portFor([stub("a", "C:/docs/a.pdf")]);
    await reconcileOpenFiles(["c:/DOCS/a.pdf"], port);
    expect(port.putFile).toHaveBeenCalledWith("a", expect.any(File));
    expect(port.updateStub).toHaveBeenCalledWith(
      "a",
      expect.objectContaining({ size: 3, lastModified: 42, isDirty: false, diskConflictAt: undefined }),
    );
    expect(port.reprocessFile).toHaveBeenCalledWith("a");
    expect(storeStirlingFile).toHaveBeenCalledTimes(1);
  });

  it("leaves other files and files with no path alone", async () => {
    const port = portFor([stub("b", "C:/docs/b.pdf"), stub("c", undefined)]);
    await reconcileOpenFiles(["C:/docs/a.pdf"], port);
    expect(port.putFile).not.toHaveBeenCalled();
  });

  it("keeps unsaved edits unless the user chose to discard them", async () => {
    const port = portFor([stub("a", "C:/docs/a.pdf", true)]);
    await reconcileOpenFiles(["C:/docs/a.pdf"], port);
    expect(port.putFile).not.toHaveBeenCalled();

    discardEditsAt(["C:/docs/a.pdf"]);
    await reconcileOpenFiles(["C:/docs/a.pdf"], port);
    expect(port.putFile).toHaveBeenCalledTimes(1);

    await reconcileOpenFiles(["C:/docs/a.pdf"], port);
    expect(port.putFile).toHaveBeenCalledTimes(1);
  });

  it("carries on when one file cannot be read", async () => {
    readPathAsFile.mockRejectedValueOnce(new Error("locked"));
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const port = portFor([stub("a", "C:/docs/a.pdf"), stub("b", "C:/docs/a.pdf")]);
    await reconcileOpenFiles(["C:/docs/a.pdf"], port);
    expect(port.putFile).toHaveBeenCalledTimes(1);
    error.mockRestore();
  });
});
