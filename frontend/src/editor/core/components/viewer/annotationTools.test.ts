import { describe, expect, it } from "vitest";
import type { AnnotationTool } from "@embedpdf/plugin-annotation";
import { registerAnnotationTools } from "@editor/components/viewer/annotationTools";

function fakeApi(initial: Record<string, unknown>[] = []) {
  const tools = new Map<string, Record<string, unknown>>(
    initial.map((t) => [t.id as string, t]),
  );
  return {
    tools,
    getTool: (id: string) =>
      tools.get(id) as unknown as AnnotationTool | undefined,
    getTools: () => [...tools.values()] as unknown as AnnotationTool[],
    addTool: (tool: AnnotationTool) => {
      tools.set(tool.id, tool);
    },
  };
}

describe("registerAnnotationTools", () => {
  it("draws every tool's annotations as vectors, plugin built-ins included", () => {
    const api = fakeApi([
      { id: "caret", behavior: { selectAfterCreate: true } },
      { id: "stamp" },
    ]);
    registerAnnotationTools(api);

    expect(api.tools.size).toBeGreaterThan(10);
    for (const tool of api.tools.values()) {
      expect(
        (tool.behavior as { useAppearanceStream?: boolean })
          .useAppearanceStream,
      ).toBe(false);
    }
    expect(
      (api.tools.get("caret")!.behavior as { selectAfterCreate: boolean })
        .selectAfterCreate,
    ).toBe(true);
  });

  it("places text boxes and notes upright on a rotated page", () => {
    const api = fakeApi();
    registerAnnotationTools(api);

    for (const id of ["text", "note"]) {
      expect(
        (api.tools.get(id)!.behavior as { insertUpright?: boolean })
          .insertUpright,
      ).toBe(true);
    }
  });
});
