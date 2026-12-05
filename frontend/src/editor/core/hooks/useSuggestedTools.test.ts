import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook } from "@testing-library/react";

import { useSuggestedTools } from "@editor/hooks/useSuggestedTools";
import { useNavigationState } from "@editor/contexts/NavigationContext";
import { useToolWorkflow } from "@editor/contexts/ToolWorkflowContext";
import type { ToolAvailabilityMap } from "@editor/hooks/useToolManagement";
import type { ToolId } from "@editor/types/toolId";
import type { ToolRegistryEntry } from "@editor/data/toolsTaxonomy";

vi.mock("@editor/contexts/NavigationContext", () => ({
  useNavigationState: vi.fn(),
}));
vi.mock("@editor/contexts/ToolWorkflowContext", () => ({
  useToolWorkflow: vi.fn(),
}));
vi.mock("@editor/hooks/useToolNavigation", () => ({
  useToolNavigation: () => ({
    getToolNavigation: (toolId: string) => ({
      href: `/${toolId}`,
      onClick: () => {},
    }),
  }),
}));

const mockNavigation = vi.mocked(useNavigationState);
const mockWorkflow = vi.mocked(useToolWorkflow);

/** A tool that can actually open, so it survives the availability filter. */
function entry(name: string): ToolRegistryEntry {
  return {
    name,
    icon: null,
    component: (() => null) as unknown as ToolRegistryEntry["component"],
  } as ToolRegistryEntry;
}

const REGISTRY: Partial<Record<ToolId, ToolRegistryEntry>> = {
  sanitize: entry("Sanitize"),
  split: entry("Split"),
  addPassword: entry("Add Password"),
  merge: entry("Merge"),
  rotate: entry("Rotate"),
  watermark: entry("Watermark"),
  // Workbench-only: no component, but still openable.
  multiTool: {
    name: "Multi Tool",
    icon: null,
    component: null,
  } as ToolRegistryEntry,
  // No component and no link - nothing to open.
  redact: {
    name: "Redact",
    icon: null,
    component: null,
  } as ToolRegistryEntry,
};

function setup(
  selectedTool: ToolId | null = null,
  toolAvailability: ToolAvailabilityMap = {},
) {
  mockNavigation.mockReturnValue({ selectedTool } as ReturnType<
    typeof useNavigationState
  >);
  mockWorkflow.mockReturnValue({
    getSelectedTool: (id: ToolId | null) =>
      id ? (REGISTRY[id] ?? null) : null,
    toolAvailability,
  } as unknown as ReturnType<typeof useToolWorkflow>);

  return renderHook(() => useSuggestedTools()).result.current.map((t) => t.id);
}

describe("useSuggestedTools", () => {
  beforeEach(() => vi.clearAllMocks());

  it("shows the curated list", () => {
    expect(setup()).toEqual(["sanitize", "split", "merge", "rotate"]);
  });

  it("never suggests the tool the user is currently in", () => {
    expect(setup("sanitize")).toEqual(["split", "merge", "rotate"]);
  });

  it("skips a tool this install cannot run", () => {
    const ids = setup(null, {
      merge: { available: false, reason: "disabledByAdmin" },
    });

    expect(ids).toEqual(["sanitize", "split", "rotate"]);
  });
});
