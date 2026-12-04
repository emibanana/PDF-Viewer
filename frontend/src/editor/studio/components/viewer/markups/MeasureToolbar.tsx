import { useTranslation } from "react-i18next";
import { ActionIcon } from "@editor/ui/ActionIcon";
import { Icon, type IconName } from "@editor/ui/Icon";
import { Tooltip } from "@editor/ui/Tooltip";
import { CLOUD_TOOL_SPECS, type CloudToolId } from "@editor/services/markups/cloudModel";
import { MEASURE_TOOL_SPECS, type MarkupKind } from "@editor/services/markups/markupModel";
import { useCalibration } from "@editor/services/markups/calibrateStore";
import { toggleSnap, toggleSnapMode, toggleToolLock, useMarkupsUi } from "@editor/services/markups/markupsUiStore";
import { armAnyTool } from "@editor/services/markups/markupController";
import { TOOL_LOCK_SHORTCUT, shortcutForTool, shortcutText } from "@editor/services/markups/toolShortcuts";
import { CALLOUT_TOOL_ID } from "@editor/components/viewer/markups/calloutCreateTool";
import type { SnapKind } from "@editor/services/markups/snapGeometry";
import { useMeasureActions } from "@editor/components/viewer/markups/useMeasureActions";

const TOOL_ICONS: Record<MarkupKind, IconName> = {
  length: "ruler-dimension-line",
  line: "slash",
  polylength: "route",
  curve: "spline",
  arc: "rainbow",
  area: "square-dashed",
  wall: "brick-wall",
  volume: "cuboid",
  angle: "triangle-right",
  count: "check",
};

const CLOUD_ICONS: Record<CloudToolId, IconName> = {
  cloudRectangle: "cloud",
  cloudEllipse: "circle-dashed",
  cloudPolygon: "pentagon",
  cloudPlus: "sticky-note",
};

export function useToolLabels(): Record<MarkupKind, string> {
  const { t } = useTranslation();
  return {
    length: t("markups.tools.length", "Length"),
    line: t("markups.tools.line", "Line"),
    polylength: t("markups.tools.polylength", "Polylength"),
    curve: t("markups.tools.curve", "Curve"),
    arc: t("markups.tools.arc", "Arc"),
    area: t("markups.tools.area", "Area"),
    wall: t("markups.tools.wall", "Wall"),
    volume: t("markups.tools.volume", "Volume"),
    angle: t("markups.tools.angle", "Angle"),
    count: t("markups.tools.count", "Count"),
  };
}

const SNAP_KIND_ORDER: readonly SnapKind[] = ["endpoint", "midpoint", "intersection", "centre", "nearest"];

/** The marker's own shapes, so the button says which point it switches. */
const SNAP_ICONS: Record<SnapKind, IconName> = {
  endpoint: "square",
  midpoint: "triangle",
  intersection: "x",
  centre: "align-center-horizontal",
  nearest: "hourglass",
};

/** An icon-only toggle whose name shows on hover and is read out by screen readers. */
function ToolButton({
  icon,
  label,
  pressed,
  disabled,
  onClick,
  testId,
}: {
  icon: IconName;
  label: string;
  pressed: boolean;
  disabled?: boolean;
  onClick: () => void;
  testId: string;
}) {
  return (
    <Tooltip content={label}>
      <ActionIcon
        variant={pressed ? "primary" : "tertiary"}
        size="sm"
        aria-label={label}
        aria-pressed={pressed}
        disabled={disabled}
        onClick={onClick}
        data-testid={testId}
      >
        <Icon name={icon} size="1.1rem" />
      </ActionIcon>
    </Tooltip>
  );
}

/** The snap switch and which kinds of point it pulls to. */
function SnapControls() {
  const { t } = useTranslation();
  const enabled = useMarkupsUi((state) => state.snapEnabled);
  const modes = useMarkupsUi((state) => state.snapModes);
  const labels: Record<SnapKind, string> = {
    endpoint: t("markups.snap.endpoint", "Endpoint"),
    midpoint: t("markups.snap.midpoint", "Midpoint"),
    intersection: t("markups.snap.intersection", "Intersection"),
    centre: t("markups.snap.centre", "Centre line"),
    nearest: t("markups.snap.nearest", "Nearest"),
  };
  return (
    <div
      className="measure-toolbar__group"
      role="group"
      aria-label={t("markups.snap.title", "Snap")}
      data-testid="markups-snap"
    >
      <ToolButton
        icon="magnet"
        label={t("markups.snap.hint", "Pull points onto the drawing's lines. Hold Alt to place a point freely.")}
        pressed={enabled}
        onClick={toggleSnap}
        testId="markups-snap-toggle"
      />
      {SNAP_KIND_ORDER.map((kind) => (
        <ToolButton
          key={kind}
          icon={SNAP_ICONS[kind]}
          label={labels[kind]}
          pressed={enabled && modes[kind]}
          disabled={!enabled}
          onClick={() => toggleSnapMode(kind)}
          testId={`markups-snap-${kind}`}
        />
      ))}
    </div>
  );
}

/** `Length (Shift+L)`: the tool's name with its single-key shortcut, when it has one. */
function withShortcut(label: string, toolId: string): string {
  const shortcut = shortcutForTool(toolId);
  return shortcut ? `${label} (${shortcutText(shortcut)})` : label;
}

/** The measurement tools. A tool stays armed after each markup; Esc abandons the one being drawn, then stops the tool. */
export function MeasureToolbar() {
  const { t } = useTranslation();
  const labels = useToolLabels();
  const cloudLabels: Record<CloudToolId, string> = {
    cloudRectangle: t("markups.tools.cloudRectangle", "Cloud"),
    cloudEllipse: t("markups.tools.cloudEllipse", "Cloud ellipse"),
    cloudPolygon: t("markups.tools.cloudPolygon", "Cloud polygon"),
    cloudPlus: t("markups.tools.cloudPlus", "Cloud+"),
  };
  const armedToolId = useMarkupsUi((state) => state.armedToolId);
  const toolLock = useMarkupsUi((state) => state.toolLock);
  const calibrating = useCalibration().active;
  const { armTool } = useMeasureActions();
  const hint =
    !calibrating && armedToolId
      ? t(
          "markups.props.armedHint",
          "Click to place points, or drag to draw an area as a rectangle. Hold Shift to keep a line horizontal or vertical. Double-click or Enter finishes. Esc cancels the shape, then stops the tool.",
        )
      : null;

  return (
    <section className="markups-section measure-toolbar" data-testid="markups-measure-toolbar">
      <div className="measure-toolbar__group" role="group" aria-label={t("markups.tools.measure", "Measure")}>
        {MEASURE_TOOL_SPECS.map((spec) => (
          <ToolButton
            key={spec.id}
            icon={TOOL_ICONS[spec.kind]}
            label={withShortcut(labels[spec.kind], spec.id)}
            pressed={armedToolId === spec.id}
            onClick={() => armTool(armedToolId === spec.id ? null : spec.id)}
            testId={`markups-tool-${spec.kind}`}
          />
        ))}
      </div>
      <div className="measure-toolbar__group" role="group" aria-label={t("markups.tools.clouds", "Clouds")}>
        {CLOUD_TOOL_SPECS.map((spec) => (
          <ToolButton
            key={spec.id}
            icon={CLOUD_ICONS[spec.id]}
            label={withShortcut(cloudLabels[spec.id], spec.id)}
            pressed={armedToolId === spec.id}
            onClick={() => armTool(armedToolId === spec.id ? null : spec.id)}
            testId={`markups-tool-${spec.id}`}
          />
        ))}
        <ToolButton
          icon="message-square"
          label={withShortcut(t("markups.tools.callout", "Callout"), CALLOUT_TOOL_ID)}
          pressed={armedToolId === CALLOUT_TOOL_ID}
          onClick={() => {
            armTool(null);
            armAnyTool(armedToolId === CALLOUT_TOOL_ID ? null : CALLOUT_TOOL_ID);
          }}
          testId="markups-tool-callout"
        />
      </div>
      <div className="measure-toolbar__group" role="group" aria-label={t("markups.toolLock.title", "Tool lock")}>
        <ToolButton
          icon={toolLock ? "lock" : "lock-open"}
          label={t("markups.toolLock.hint", "Tool lock: every markup tool stays armed until Esc ({{key}})", {
            key: shortcutText(TOOL_LOCK_SHORTCUT),
          })}
          pressed={toolLock}
          onClick={toggleToolLock}
          testId="markups-tool-lock"
        />
      </div>
      <SnapControls />
      {hint && <p className="markups-hint">{hint}</p>}
    </section>
  );
}
