import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useDocumentState } from "@embedpdf/core/react";
import { useCalibration } from "@editor/services/markups/calibrateStore";
import { isMeasureToolArmed } from "@editor/services/markups/markupController";
import { useMarkupsUi } from "@editor/services/markups/markupsUiStore";
import type { SnapKind } from "@editor/services/markups/snapGeometry";
import { setSnapZoom, useSnapMarker, warmSnapPage } from "@editor/services/markups/snapStore";

const SHAPES: Record<SnapKind, string> = {
  endpoint: "M3 3H13V13H3Z",
  midpoint: "M8 2.5L13.5 13H2.5Z",
  intersection: "M3 3L13 13M13 3L3 13",
  nearest: "M3 3H13L3 13H13Z",
};

/**
 * The snap marker on one page: a shape per kind of snap point (square corner, triangle middle,
 * cross intersection, hourglass nearest) where the next point will land. Also tells the snap
 * store this page's zoom and has it read the page's lines while a tool that snaps is in use.
 */
export function SnapMarkerLayer({ documentId, pageIndex }: { documentId: string; pageIndex: number }) {
  const { t } = useTranslation();
  const zoom = useDocumentState(documentId)?.scale ?? 1;
  const marker = useSnapMarker();
  const snapEnabled = useMarkupsUi((state) => state.snapEnabled);
  const toolArmed = useMarkupsUi((state) => isMeasureToolArmed(state.armedToolId));
  const calibrating = useCalibration().active;
  const active = snapEnabled && (toolArmed || calibrating);

  useEffect(() => setSnapZoom(zoom), [zoom]);
  useEffect(() => {
    if (active) warmSnapPage(pageIndex);
  }, [active, pageIndex]);

  if (!marker || marker.pageIndex !== pageIndex || !active) return null;
  const labels: Record<SnapKind, string> = {
    endpoint: t("markups.snap.endpoint", "Endpoint"),
    midpoint: t("markups.snap.midpoint", "Midpoint"),
    intersection: t("markups.snap.intersection", "Intersection"),
    nearest: t("markups.snap.nearest", "Nearest"),
  };
  return (
    <div
      className="snap-marker"
      data-testid="snap-marker"
      data-kind={marker.kind}
      style={{ left: marker.point.x * zoom, top: marker.point.y * zoom }}
      aria-hidden
    >
      <svg width="16" height="16" viewBox="0 0 16 16">
        <path d={SHAPES[marker.kind]} className="snap-marker__halo" />
        <path d={SHAPES[marker.kind]} className="snap-marker__shape" />
      </svg>
      <span className="snap-marker__label">{labels[marker.kind]}</span>
    </div>
  );
}
