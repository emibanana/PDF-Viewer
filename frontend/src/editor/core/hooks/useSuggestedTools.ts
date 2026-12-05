import { useMemo } from "react";
import { useNavigationState } from "@editor/contexts/NavigationContext";
import { useToolNavigation } from "@editor/hooks/useToolNavigation";
import { useToolWorkflow } from "@editor/contexts/ToolWorkflowContext";
import { isComingSoonTool } from "@editor/data/toolsTaxonomy";
import { ToolId } from "@editor/types/toolId";

export interface SuggestedTool {
  id: ToolId;
  title: string;
  icon: React.ReactNode;
  href: string;
  onClick: (e: React.MouseEvent) => void;
}

const SUGGESTED_TOOL_IDS: ToolId[] = ["sanitize", "split", "merge", "rotate"];

const SUGGESTION_COUNT = 4;

/**
 * What to do next with the file that just came out of a tool: a curated list,
 * skipping the current tool and any tool this install cannot open.
 */
export function useSuggestedTools(): SuggestedTool[] {
  const { selectedTool } = useNavigationState();
  const { getToolNavigation } = useToolNavigation();
  const { getSelectedTool, toolAvailability } = useToolWorkflow();

  return useMemo(() => {
    const suggestions: SuggestedTool[] = [];
    const seen = new Set<ToolId>();

    for (const id of SUGGESTED_TOOL_IDS) {
      if (id === selectedTool || seen.has(id)) continue;
      const tool = getSelectedTool(id);
      // A card that cannot open anything is worse than a shorter list, and a
      // tool this install has disabled or cannot run is one of those.
      if (!tool || isComingSoonTool(id, tool)) continue;
      if (toolAvailability[id]?.available === false) continue;

      seen.add(id);
      suggestions.push({
        id,
        title: tool.name,
        icon: tool.icon,
        ...getToolNavigation(id, tool),
      });
      if (suggestions.length === SUGGESTION_COUNT) break;
    }

    return suggestions;
  }, [
    selectedTool,
    getToolNavigation,
    getSelectedTool,
    toolAvailability,
  ]);
}
