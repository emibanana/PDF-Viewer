import { useEffect } from "react";
import { useDocumentState } from "@embedpdf/core/react";
import { useCalibration } from "@editor/services/markups/calibrateStore";
import { isMeasureToolArmed } from "@editor/services/markups/markupController";
import { useMarkupsUi } from "@editor/services/markups/markupsUiStore";
import type { SnapKind } from "@editor/services/markups/snapGeometry";
import { useNodeEditSnapping } from "@editor/services/markups/nodeEditSnap";
import { clearSnapMarker, getSnapMarker, setSnapZoom, useSnapMarker, warmSnapPage } from "@editor/services/markups/snapStore";

const SHAPES: Record<SnapKind, string> = {
  endpoint: "M3 3H13V13H3Z",
  midpoint: "M8 2.5L13.5 13H2.5Z",
  intersection: "M3 3L13 13M13 3L3 13",
  centre: "M2 8H14M8 4V12",
  nearest: "M3 3H13L3 13H13Z",
};

/** The pointer itself: a small square with a cross, so the point to be placed reads at a glance. */
const FREE_SHAPE = "M4.5 4.5H11.5V11.5H4.5ZM8 6V10M6 8H10";

/**
 * The drawing cursor on one page while a measurement tool, a calibration or a node drag is in use: hairlines
 * across the whole page through the point the next click will place, and a small glyph on it.
 * The glyph is a shape per kind of snap (square corner, triangle middle, cross intersection,
 * line centre, hourglass nearest) when the point was pulled onto the drawing, else a square with a cross.
 * Also tells the snap store this page's zoom and has it read the page's lines.
 */
export function SnapMarkerLayer({ documentId, pageIndex }: { documentId: string; pageIndex: number }) {
  const zoom = useDocumentState(documentId)?.scale ?? 1;
  const marker = useSnapMarker();
  const toolArmed = useMarkupsUi((state) => isMeasureToolArmed(state.armedToolId));
  const calibrating = useCalibration().active;
  const nodeEditing = useNodeEditSnapping();
  const active = toolArmed || calibrating || nodeEditing;

  useEffect(() => setSnapZoom(zoom), [zoom]);
  useEffect(() => {
    if (active) warmSnapPage(pageIndex);
  }, [active, pageIndex]);
  // A marker left on a page that scrolled away would reappear, frozen, when it scrolls back.
  useEffect(
    () => () => {
      if (getSnapMarker()?.pageIndex === pageIndex) clearSnapMarker();
    },
    [pageIndex],
  );

  if (!marker || marker.pageIndex !== pageIndex || !active) return null;
  const x = marker.point.x * zoom;
  const y = marker.point.y * zoom;
  const shape = marker.kind ? SHAPES[marker.kind] : FREE_SHAPE;
  return (
    <div className="snap-crosshair" data-testid="snap-marker" data-kind={marker.kind ?? "free"} aria-hidden>
      <div className="snap-crosshair__line snap-crosshair__line--h" style={{ top: y }} />
      <div className="snap-crosshair__line snap-crosshair__line--v" style={{ left: x }} />
      <svg className="snap-marker" width="16" height="16" viewBox="0 0 16 16" style={{ left: x, top: y }}>
        <path d={shape} className="snap-marker__halo" />
        <path d={shape} className={marker.kind ? "snap-marker__shape snap-marker__shape--snapped" : "snap-marker__shape"} />
      </svg>
    </div>
  );
}
