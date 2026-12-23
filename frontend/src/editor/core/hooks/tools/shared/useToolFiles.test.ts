import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FileId } from "@editor/types/fileContext";

const viewer = { activeFileIndex: 1 };
const navigation = { workbench: "viewer" };
const open = {
  files: ["a", "b", "c"].map((id) => ({ fileId: id as FileId })),
};
vi.mock("@editor/contexts/ViewerContext", () => ({ useViewer: () => viewer }));
vi.mock("@editor/contexts/NavigationContext", () => ({
  useNavigationState: () => navigation,
}));
vi.mock("@editor/contexts/FileContext", () => ({ useAllFiles: () => open }));

import {
  resetToolFiles,
  toggleToolFile,
  useToolFiles,
  type ToolFileScope,
} from "@editor/hooks/tools/shared/useToolFiles";

const ids = (scope: ToolFileScope) => {
  const { result } = renderHook(() => useToolFiles(scope));
  return () => result.current.map((file) => file.fileId);
};

describe("useToolFiles", () => {
  beforeEach(() => {
    act(resetToolFiles);
    navigation.workbench = "viewer";
  });

  it("starts with the viewed file and adds the ticked ones after it", () => {
    const files = ids("viewed");
    expect(files()).toEqual(["b"]);
    act(() => toggleToolFile("a" as FileId));
    expect(files()).toEqual(["b", "a"]);
    act(() => toggleToolFile("a" as FileId));
    expect(files()).toEqual(["b"]);
  });

  it("starts with every file, in order, where the tool works on all of them", () => {
    const files = ids("all");
    expect(files()).toEqual(["a", "b", "c"]);
    act(() => toggleToolFile("b" as FileId));
    expect(files()).toEqual(["a", "c"]);
  });

  it("covers every open file outside the viewer", () => {
    navigation.workbench = "pageEditor";
    expect(ids("viewed")()).toEqual(["a", "b", "c"]);
  });
});
