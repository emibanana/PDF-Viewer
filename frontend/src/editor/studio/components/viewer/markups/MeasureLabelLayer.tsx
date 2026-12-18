import { useEffect, useMemo } from "react";
import { useDocumentState } from "@embedpdf/core/react";
import { useAnnotation } from "@embedpdf/plugin-annotation/react";
import { markupExtrasFor } from "@editor/services/markups/fileMarkupExtras";
import { placeForeignCaption } from "@editor/services/markups/foreignCaption";
import type { VectorText } from "@editor/services/pdfEdit/appearanceVectors";
import { CalibrateOverlay } from "@editor/components/viewer/markups/CalibrateOverlay";
import { ImageCropOverlay } from "@editor/components/viewer/markups/ImageCropOverlay";
import { SnapMarkerLayer } from "@editor/components/viewer/markups/SnapMarkerLayer";
import { useMeasureToolInteraction } from "@editor/components/viewer/markups/useMeasureToolInteraction";
import { curveHandleCss, curveHandleIndices } from "@editor/services/markups/curveEditing";
import { dimensionStyleOf } from "@editor/services/markups/dimensionLayout";
import { labelAnchor, measuredFigure, readableTextColor } from "@editor/services/markups/labelPlacement";
import {
  cutoutPolygons,
  isOwnMarkup,
  markupKindOf,
  readMarkupCustom,
  type MarkupPoint,
} from "@editor/services/markups/markupModel";
import { clearOrphanedMeasureDraft, draftShape, useMeasureDraft } from "@editor/services/markups/measureDraft";
import { DEFAULT_PRECISION } from "@editor/services/markups/measureMath";
import { normalizeTurns } from "@editor/services/markups/pageGeometry";
import { useActiveFileKey, usePageScale } from "@editor/services/markups/pageScaleStore";
import { useMarkupsUi } from "@editor/services/markups/markupsUiStore";
import { isHiddenAnnotation } from "@editor/services/markups/propertyPatches";
import "@editor/components/viewer/markups/MarkupsDocks.css";

interface PlacedCutouts {
  id: string;
  stroke: string;
  holes: MarkupPoint[][];
}

/**
 * The holes of areas and volumes with cutouts, hatched over the markup. A PDF polygon has one
 * outline, so the holes are drawn here rather than in the saved appearance; the measured value
 * already leaves them out.
 */
function CutoutLayer({ cutouts, zoom }: { cutouts: PlacedCutouts[]; zoom: number }) {
  if (cutouts.length === 0) return null;
  const px = (point: MarkupPoint) => `${point.x * zoom},${point.y * zoom}`;
  return (
    <svg className="measure-cutout-layer" aria-hidden data-testid="measure-cutouts">
      <defs>
        <pattern id="measure-cutout-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="6" className="measure-cutout-hatch" />
        </pattern>
      </defs>
      {cutouts.map((entry) =>
        entry.holes.map((hole, index) => (
          <polygon
            key={`${entry.id}:${index}`}
            className="measure-cutout"
            points={hole.map(px).join(" ")}
            style={{ ["--measure-cutout-stroke" as string]: entry.stroke }}
          />
        )),
      )}
    </svg>
  );
}

interface PlacedCaption {
  id: string;
  rect: { x: number; y: number; width: number; height: number };
  runs: VectorText[];
}

function CaptionLayer({ captions, zoom }: { captions: PlacedCaption[]; zoom: number }) {
  return captions.map(({ id, rect, runs }) => (
    <svg
      key={id}
      data-testid="measure-caption"
      aria-hidden
      width={rect.width * zoom}
      height={rect.height * zoom}
      viewBox={`0 0 ${rect.width} ${rect.height}`}
      style={{
        position: "absolute",
        left: rect.x * zoom,
        top: rect.y * zoom,
        overflow: "visible",
        pointerEvents: "none",
        zIndex: 3,
      }}
    >
      {runs.map((run, i) => {
        const [a, b, c, d, e, f] = run.matrix;
        return (
          // Text space runs y up, SVG text y down.
          <text
            key={i}
            transform={`matrix(${a} ${b} ${-c} ${-d} ${e} ${f})`}
            fontFamily="Helvetica, Arial, sans-serif"
            fontSize={run.size}
            fill={run.fill}
          >
            {run.text}
          </text>
        );
      })}
    </svg>
  ));
}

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
  // The page's handler goes with the page, so a half-drawn measurement cannot outlive it.
  useEffect(() => () => clearOrphanedMeasureDraft(pageIndex), [pageIndex]);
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
  const showLabels = useMarkupsUi((uiState) => uiState.measureLabels);

  // Keyed on the maps, not `state`: selecting a markup or arming a tool replaces `state` but leaves
  // them alone, and every mounted page would otherwise re-measure all of its markups.
  const byUid = state?.byUid;
  const pageUids = state?.pages[pageIndex];
  const captions = useMemo<PlacedCaption[]>(() => {
    if (!byUid) return [];
    const placed: PlacedCaption[] = [];
    for (const uid of pageUids ?? []) {
      const tracked = byUid[uid];
      if (!tracked || tracked.commitState === "deleted" || isHiddenAnnotation(tracked.object)) continue;
      const annotation = tracked.object;
      const caption = markupExtrasFor(annotation.id)?.caption;
      const kind = caption && !isOwnMarkup(annotation) ? markupKindOf(annotation) : null;
      if (!caption || !kind || kind === "length") continue;
      const anchor = labelAnchor(annotation, kind);
      if (!anchor) continue;
      const { origin, size } = annotation.rect;
      placed.push({
        id: annotation.id,
        rect: { x: origin.x, y: origin.y, width: size.width, height: size.height },
        runs: placeForeignCaption(annotation, caption, anchor, turns),
      });
    }
    return placed;
  }, [byUid, pageUids, turns]);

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
      if (kind !== "length" && !isOwnMarkup(annotation) && markupExtrasFor(annotation.id)?.caption) continue;
      const text = kind ? measuredFigure(annotation, pageScale) : null;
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

  const cutouts = useMemo<PlacedCutouts[]>(() => {
    if (!byUid) return [];
    const placed: PlacedCutouts[] = [];
    for (const uid of pageUids ?? []) {
      const tracked = byUid[uid];
      if (!tracked || tracked.commitState === "deleted" || isHiddenAnnotation(tracked.object)) continue;
      const holes = cutoutPolygons(tracked.object);
      if (holes.length === 0) continue;
      const stroke = "strokeColor" in tracked.object ? tracked.object.strokeColor : undefined;
      placed.push({ id: tracked.object.id, stroke: stroke || "#e53935", holes });
    }
    return placed;
  }, [byUid, pageUids]);

  const handleCss = useMemo(() => {
    const selected = state?.selectedUids?.length === 1 ? state.byUid[state.selectedUids[0]] : undefined;
    const custom = selected && selected.object.pageIndex === pageIndex ? readMarkupCustom(selected.object.custom) : undefined;
    return custom?.controlPoints ? curveHandleCss(pageIndex, curveHandleIndices(custom.controlPoints, custom.kind)) : null;
  }, [state, pageIndex]);

  return (
    <>
      {handleCss && <style>{handleCss}</style>}
      <CutoutLayer cutouts={cutouts} zoom={zoom} />
      <CaptionLayer captions={captions} zoom={zoom} />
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
