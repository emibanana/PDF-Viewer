import { useMemo } from "react";
import { useDocumentState } from "@embedpdf/core/react";
import { useAnnotation } from "@embedpdf/plugin-annotation/react";
import { CalibrateOverlay } from "@editor/components/viewer/markups/CalibrateOverlay";
import { ImageCropOverlay } from "@editor/components/viewer/markups/ImageCropOverlay";
import { SnapMarkerLayer } from "@editor/components/viewer/markups/SnapMarkerLayer";
import { useMeasureToolInteraction } from "@editor/components/viewer/markups/useMeasureToolInteraction";
import { curveHandleCss, curveHandleIndices } from "@editor/services/markups/curveEditing";
import { dimensionStyleOf } from "@editor/services/markups/dimensionLayout";
import { labelAnchor, readableTextColor } from "@editor/services/markups/labelPlacement";
import { markupKindOf, readMarkupCustom } from "@editor/services/markups/markupModel";
import { draftShape, useMeasureDraft } from "@editor/services/markups/measureDraft";
import { DEFAULT_PRECISION, computeMeasurement, formatPrimary } from "@editor/services/markups/measureMath";
import { normalizeTurns } from "@editor/services/markups/pageGeometry";
import { useActiveFileKey, usePageScale } from "@editor/services/markups/pageScaleStore";
import { useMarkupsUi } from "@editor/services/markups/markupsUiStore";
import { isHiddenAnnotation } from "@editor/services/markups/propertyPatches";
import "@editor/components/viewer/markups/MarkupsDocks.css";

interface PlacedLabel {
  id: string;
  text: string;
  background: string | undefined;
  color: string;
  /** Page pixels at the current zoom, in the page's unrotated space. */
  x: number;
  y: number;
}

function MeasureDraftOverlay({ pageIndex, zoom, turns }: { pageIndex: number; zoom: number; turns: number }) {
  const draft = useMeasureDraft();
  const pageScale = usePageScale(useActiveFileKey(), pageIndex);
  const shape = useMemo(
    () =>
      draft?.pageIndex === pageIndex
        ? draftShape(draft, pageScale?.scale ?? null, pageScale?.precision ?? DEFAULT_PRECISION)
        : null,
    [draft, pageIndex, pageScale],
  );
  if (!shape) return null;
  const px = (point: { x: number; y: number }) => `${point.x * zoom},${point.y * zoom}`;
  return (
    <div
      className={draft?.kind === "calibrate" ? "measure-draft measure-draft--calibrate" : "measure-draft"}
      data-testid="measure-draft"
      aria-hidden
    >
      <svg className="measure-draft__svg">
        <polyline className="measure-draft__line" points={shape.path.map(px).join(" ")} />
        {shape.closing && (
          <polyline
            className="measure-draft__line measure-draft__line--dotted"
            data-testid="measure-draft-closing"
            points={shape.closing.map(px).join(" ")}
          />
        )}
      </svg>
      {shape.text && shape.textAt && (
        <span
          className="measure-draft__text"
          data-testid="measure-draft-text"
          style={{
            left: shape.textAt.x * zoom,
            top: shape.textAt.y * zoom,
            transform: `translate(-50%, -50%) rotate(${-turns * 90}deg)`,
          }}
        >
          {shape.text}
        </span>
      )}
    </div>
  );
}

/**
 * The measured value of each measurement markup on a page (ours, and `*Dimension` annotations
 * other programs wrote, measured on the page's scale), drawn on it, plus the click
 * layer for calibration. The pills only show while the viewer bar's toggle is on; a Length shows
 * its value as its own caption instead. Labels are an overlay, not part of the saved appearance: they are
 * computed from the geometry and the page's scale, so they follow edits and scale changes, keep
 * one screen size at every zoom and are turned back upright on a rotated page. A markup that is
 * hidden or deleted has no label.
 */
export function MeasureLabelLayer({ documentId, pageIndex }: { documentId: string; pageIndex: number }) {
  useMeasureToolInteraction();
  const { state } = useAnnotation(documentId);
  const documentState = useDocumentState(documentId);
  const zoom = documentState?.scale ?? 1;
  const turns = normalizeTurns((documentState?.document?.pages?.[pageIndex]?.rotation ?? 0) + (documentState?.rotation ?? 0));
  const pageScale = usePageScale(useActiveFileKey(), pageIndex);
  const showLabels = useMarkupsUi((uiState) => uiState.showMeasureLabels);

  // Keyed on the maps, not `state`: selecting a markup or arming a tool replaces `state` but leaves
  // them alone, and every mounted page would otherwise re-measure all of its markups.
  const byUid = state?.byUid;
  const pageUids = state?.pages[pageIndex];
  const labels = useMemo<PlacedLabel[]>(() => {
    if (!byUid) return [];
    const placed: PlacedLabel[] = [];
    for (const uid of pageUids ?? []) {
      const tracked = byUid[uid];
      if (!tracked || tracked.commitState === "deleted") continue;
      const annotation = tracked.object;
      if (isHiddenAnnotation(annotation)) continue;
      const kind = markupKindOf(annotation);
      if (kind === "length" && dimensionStyleOf(annotation).caption !== "none") continue;
      const measurement = kind ? computeMeasurement(annotation, pageScale?.scale ?? null) : null;
      const text = measurement ? formatPrimary(measurement, pageScale?.precision ?? DEFAULT_PRECISION) : null;
      const anchor = kind ? labelAnchor(annotation, kind) : null;
      if (!text || !anchor) continue;
      const background = "strokeColor" in annotation ? annotation.strokeColor : undefined;
      placed.push({
        id: annotation.id,
        text,
        background,
        color: readableTextColor(background),
        x: anchor.x * zoom,
        y: anchor.y * zoom,
      });
    }
    return placed;
  }, [byUid, pageUids, zoom, pageScale]);

  const handleCss = useMemo(() => {
    const selected = state?.selectedUids?.length === 1 ? state.byUid[state.selectedUids[0]] : undefined;
    const controlPoints =
      selected && selected.object.pageIndex === pageIndex
        ? readMarkupCustom(selected.object.custom)?.controlPoints
        : undefined;
    return controlPoints ? curveHandleCss(pageIndex, curveHandleIndices(controlPoints)) : null;
  }, [state, pageIndex]);

  return (
    <>
      {handleCss && <style>{handleCss}</style>}
      {showLabels && labels.length > 0 && (
        <div className="measure-label-layer" aria-hidden>
          {labels.map((label) => (
            <span
              key={label.id}
              className="measure-label"
              data-testid="measure-label"
              style={{
                left: label.x,
                top: label.y,
                transform: `translate(-50%, -50%) rotate(${-turns * 90}deg)`,
                ["--measure-label-bg" as string]: label.background,
                ["--measure-label-fg" as string]: label.color,
              }}
            >
              {label.text}
            </span>
          ))}
        </div>
      )}
      <MeasureDraftOverlay pageIndex={pageIndex} zoom={zoom} turns={turns} />
      <CalibrateOverlay documentId={documentId} pageIndex={pageIndex} />
      <SnapMarkerLayer documentId={documentId} pageIndex={pageIndex} />
      <ImageCropOverlay documentId={documentId} pageIndex={pageIndex} />
    </>
  );
}
