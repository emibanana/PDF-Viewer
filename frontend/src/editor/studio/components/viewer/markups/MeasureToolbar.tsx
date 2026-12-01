import { useTranslation } from "react-i18next";
import { Button } from "@editor/ui/Button";
import { Icon, type IconName } from "@editor/ui/Icon";
import { CLOUD_TOOL_SPECS, type CloudToolId } from "@editor/services/markups/cloudModel";
import { MEASURE_TOOL_SPECS, type MarkupKind } from "@editor/services/markups/markupModel";
import { useCalibration } from "@editor/services/markups/calibrateStore";
import { toggleSnap, toggleSnapMode, useMarkupsUi } from "@editor/services/markups/markupsUiStore";
import type { SnapKind } from "@editor/services/markups/snapGeometry";
import { useMeasureActions } from "@editor/components/viewer/markups/useMeasureActions";

const TOOL_ICONS: Record<MarkupKind, IconName> = {
  length: "ruler",
  polylength: "route",
  curve: "spline",
  area: "square-dashed",
  wall: "layers",
  volume: "boxes",
  angle: "triangle",
  count: "check",
};

export function useToolLabels(): Record<MarkupKind, string> {
  const { t } = useTranslation();
  return {
    length: t("markups.tools.length", "Length"),
    polylength: t("markups.tools.polylength", "Polylength"),
    curve: t("markups.tools.curve", "Curve"),
    area: t("markups.tools.area", "Area"),
    wall: t("markups.tools.wall", "Wall"),
    volume: t("markups.tools.volume", "Volume"),
    angle: t("markups.tools.angle", "Angle"),
    count: t("markups.tools.count", "Count"),
  };
}

const SNAP_KIND_ORDER: readonly SnapKind[] = ["endpoint", "midpoint", "intersection", "nearest"];

/** The snap switch and which kinds of point it pulls to. */
function SnapControls() {
  const { t } = useTranslation();
  const enabled = useMarkupsUi((state) => state.snapEnabled);
  const modes = useMarkupsUi((state) => state.snapModes);
  const labels: Record<SnapKind, string> = {
    endpoint: t("markups.snap.endpoint", "Endpoint"),
    midpoint: t("markups.snap.midpoint", "Midpoint"),
    intersection: t("markups.snap.intersection", "Intersection"),
    nearest: t("markups.snap.nearest", "Nearest"),
  };
  return (
    <div className="markups-dock__tools" role="group" aria-label={t("markups.snap.title", "Snap")} data-testid="markups-snap">
      <Button
        size="sm"
        variant={enabled ? "primary" : "secondary"}
        leftSection={<Icon name="scan" size="1rem" />}
        aria-pressed={enabled}
        title={t("markups.snap.hint", "Pull points onto the drawing's lines. Hold Alt to place a point freely.")}
        onClick={toggleSnap}
        data-testid="markups-snap-toggle"
      >
        {t("markups.snap.title", "Snap")}
      </Button>
      {SNAP_KIND_ORDER.map((kind) => (
        <Button
          key={kind}
          size="sm"
          variant={enabled && modes[kind] ? "primary" : "secondary"}
          disabled={!enabled}
          aria-pressed={modes[kind]}
          onClick={() => toggleSnapMode(kind)}
          data-testid={`markups-snap-${kind}`}
        >
          {labels[kind]}
        </Button>
      ))}
    </div>
  );
}

/** The measurement tools. A tool stays armed after each markup; Esc stops it. */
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
  const calibrating = useCalibration().active;
  const { armTool } = useMeasureActions();
  const hint = calibrating
    ? t("markups.calibrate.hint", "Click two points a known distance apart. Esc cancels.")
    : armedToolId
      ? t("markups.props.armedHint", "Click to place points. Double-click or Enter finishes. Esc stops the tool.")
      : null;

  return (
    <section className="markups-section" data-testid="markups-measure-toolbar">
      <div className="markups-dock__tools">
        {MEASURE_TOOL_SPECS.map((spec) => (
          <Button
            key={spec.id}
            size="sm"
            variant={armedToolId === spec.id ? "primary" : "secondary"}
            leftSection={<Icon name={TOOL_ICONS[spec.kind]} size="1rem" />}
            aria-pressed={armedToolId === spec.id}
            onClick={() => armTool(armedToolId === spec.id ? null : spec.id)}
            data-testid={`markups-tool-${spec.kind}`}
          >
            {labels[spec.kind]}
          </Button>
        ))}
      </div>
      <div className="markups-dock__tools" role="group" aria-label={t("markups.tools.clouds", "Clouds")}>
        {CLOUD_TOOL_SPECS.map((spec) => (
          <Button
            key={spec.id}
            size="sm"
            variant={armedToolId === spec.id ? "primary" : "secondary"}
            leftSection={<Icon name="cloud" size="1rem" />}
            aria-pressed={armedToolId === spec.id}
            onClick={() => armTool(armedToolId === spec.id ? null : spec.id)}
            data-testid={`markups-tool-${spec.id}`}
          >
            {cloudLabels[spec.id]}
          </Button>
        ))}
      </div>
      <SnapControls />
      {hint && <p className="markups-hint">{hint}</p>}
    </section>
  );
}
