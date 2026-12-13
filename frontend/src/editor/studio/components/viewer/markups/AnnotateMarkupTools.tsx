import { Group, Tooltip } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { ActionIcon } from "@editor/ui/ActionIcon";
import { Icon, type IconName } from "@editor/ui/Icon";
import { CALLOUT_TOOL_ID } from "@editor/components/viewer/markups/calloutCreateTool";
import { armAnyTool } from "@editor/services/markups/markupController";
import { useMarkupsUi } from "@editor/services/markups/markupsUiStore";

interface AnnotateMarkupToolsProps {
  disabled: boolean;
  /** Puts the panel's own tool down first, so only one tool is armed. */
  onBeforeArm: () => void;
}

/** The callout and revision cloud tools, for the Annotate panel; the Measure toolbar offers them too. */
export function AnnotateMarkupTools({ disabled, onBeforeArm }: AnnotateMarkupToolsProps) {
  const { t } = useTranslation();
  const armedToolId = useMarkupsUi((state) => state.armedToolId);
  const tools: { id: string; label: string; icon: IconName }[] = [
    {
      id: CALLOUT_TOOL_ID,
      label: t("markups.tools.callout", "Callout"),
      icon: "message-square",
    },
    {
      id: "cloudRectangle",
      label: t("markups.tools.cloudRectangle", "Cloud"),
      icon: "cloud",
    },
    {
      id: "cloudPolygon",
      label: t("markups.tools.cloudPolygon", "Cloud polygon"),
      icon: "pentagon",
    },
    {
      id: "cloudPlus",
      label: t("markups.tools.cloudPlus", "Cloud+"),
      icon: "sticky-note",
    },
  ];
  return (
    <Group gap="xs">
      {tools.map((tool) => (
        <Tooltip key={tool.id} label={tool.label} withArrow>
          <ActionIcon
            variant={armedToolId === tool.id && !disabled ? "primary" : "tertiary"}
            disabled={disabled}
            aria-label={tool.label}
            data-testid={`annotate-tool-${tool.id}`}
            onClick={() => {
              const armed = armedToolId === tool.id;
              onBeforeArm();
              armAnyTool(armed ? null : tool.id);
            }}
          >
            <Icon name={tool.icon} size="1.25rem" />
          </ActionIcon>
        </Tooltip>
      ))}
    </Group>
  );
}
