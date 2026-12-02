import type { PointerEvent as ReactPointerEvent } from "react";
import { useRef, useState } from "react";
import { PdfAnnotationBorderStyle, PdfAnnotationSubtype, type PdfLineAnnoObject } from "@embedpdf/models";
import type { AnnotationRendererProps, BoxedAnnotationRenderer } from "@embedpdf/plugin-annotation/react";
import { dimensionLayout, dimensionStyleOf } from "@editor/services/markups/dimensionLayout";
import { captionOrigin, leaderFromPoint } from "@editor/services/markups/dimensionGeometry";
import { updateMarkup } from "@editor/services/markups/markupController";
import { markupKindOf, mergeMarkupCustom, type MarkupPoint } from "@editor/services/markups/markupModel";
import { useActiveFileKey, usePageScale } from "@editor/services/markups/pageScaleStore";
import { pageTurnsOf } from "@editor/services/markups/pageTurns";

/** The clickable width around a line, on screen, so a 1 pt dimension is still easy to pick. */
const MIN_HIT_PX = 20;
const HANDLE_RADIUS_PX = 5;
const HANDLE_COLOR = "#1976d2";
/** A dragged offset snaps to this many points, which is finer than anyone places it by eye. */
const OFFSET_STEP = 0.1;

const round = (value: number) => Math.round(value * 1000) / 1000;

/**
 * A Length drawn as Bluebeam draws one: leader lines out from the two measured points to an
 * offset dimension line that ends in arrowheads and carries the measured value as a caption.
 * Vector SVG, so it stays sharp at any zoom and costs no bitmap; the value is measured here on the
 * page's scale, so a rescale updates it without touching the annotation. While selected, a handle
 * on the dimension line drags it nearer or further from the measured points.
 */
export function DimensionAnnotation({ currentObject, isSelected, scale, pageIndex, onClick }: AnnotationRendererProps) {
  const line = currentObject as PdfLineAnnoObject;
  const pageScale = usePageScale(useActiveFileKey(), pageIndex);
  const svg = useRef<SVGSVGElement>(null);
  const [dragged, setDragged] = useState<number | null>(null);
  const layout = dimensionLayout(line, pageScale, dragged ?? undefined, pageTurnsOf(pageIndex));
  if (!layout) return null;

  const { geometry, style, text } = layout;
  const { origin, size } = line.rect;
  const at = (point: MarkupPoint) => `${round(point.x - origin.x)} ${round(point.y - origin.y)}`;
  const segments = [...geometry.leaders, ...geometry.line].map(([from, to]) => `M${at(from)}L${at(to)}`).join("");
  const arrows = geometry.arrows.map(([tip, a, b]) => `M${at(tip)}L${at(a)}L${at(b)}Z`).join("");
  const dash =
    line.strokeStyle === PdfAnnotationBorderStyle.DASHED && line.strokeDashArray ? line.strokeDashArray.join(",") : undefined;
  const hit = Math.max(style.strokeWidth, MIN_HIT_PX / scale);
  const pointerEvents = !onClick ? "none" : isSelected ? "none" : "visible";
  const middle = geometry.middle;

  const caption = geometry.caption;
  const captionAt = caption && captionOrigin(caption, true);

  const toPage = (event: ReactPointerEvent): MarkupPoint | null => {
    const matrix = svg.current?.getScreenCTM();
    if (!matrix) return null;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    return { x: point.x + origin.x, y: point.y + origin.y };
  };
  const startDrag = (event: ReactPointerEvent<SVGCircleElement>) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragged(style.leader);
  };
  const moveDrag = (event: ReactPointerEvent<SVGCircleElement>) => {
    if (dragged === null) return;
    const point = toPage(event);
    if (!point) return;
    const offset = leaderFromPoint(line.linePoints.start, line.linePoints.end, point, true);
    setDragged(Math.round(offset / OFFSET_STEP) * OFFSET_STEP);
  };
  const endDrag = (event: ReactPointerEvent<SVGCircleElement>) => {
    if (dragged === null) return;
    event.currentTarget.releasePointerCapture(event.pointerId);
    const leader = dragged;
    setDragged(null);
    const base = dimensionStyleOf(line);
    if (Math.abs(leader - base.leader) < OFFSET_STEP / 2) return;
    updateMarkup(pageIndex, line.id, {
      custom: mergeMarkupCustom(line.custom, {
        kind: "length",
        leader,
        extension: base.extension,
        caption: base.caption,
      }),
    });
  };

  return (
    <svg
      ref={svg}
      data-testid="dimension-annotation"
      style={{
        position: "absolute",
        width: size.width * scale,
        height: size.height * scale,
        pointerEvents: "none",
        zIndex: 2,
        overflow: "visible",
      }}
      width={size.width * scale}
      height={size.height * scale}
      viewBox={`0 0 ${size.width} ${size.height}`}
    >
      <path
        d={segments + arrows}
        fill="transparent"
        stroke="transparent"
        strokeWidth={hit}
        onPointerDown={onClick}
        style={{ cursor: isSelected ? "move" : onClick ? "pointer" : "default", pointerEvents }}
      />
      <g opacity={line.opacity} stroke={line.strokeColor} strokeWidth={style.strokeWidth} fill="none" style={{ pointerEvents: "none" }}>
        <path d={segments} strokeDasharray={dash} />
        <path d={arrows} fill={line.strokeColor} strokeLinejoin="miter" />
      </g>
      {caption && captionAt && text && (
        <text
          data-testid="dimension-caption"
          transform={`translate(${at(captionAt)}) rotate(${(caption.angle * 180) / Math.PI})`}
          fontFamily="Helvetica, Arial, sans-serif"
          fontSize={caption.height}
          fill={line.strokeColor}
          opacity={line.opacity}
          style={{ pointerEvents: "none", userSelect: "none" }}
        >
          {text}
        </text>
      )}
      {isSelected && (
        <circle
          data-testid="dimension-offset-handle"
          cx={middle.x - origin.x}
          cy={middle.y - origin.y}
          r={HANDLE_RADIUS_PX / scale}
          fill="#fff"
          stroke={HANDLE_COLOR}
          strokeWidth={1.5 / scale}
          style={{ pointerEvents: "all", cursor: "grab", touchAction: "none" }}
          onPointerDown={startDrag}
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        />
      )}
    </svg>
  );
}

/**
 * Takes over every Length, whether ours or a `LineDimension` from Revu or Acrobat. Keeps the
 * plugin's line behaviour: two vertex handles on the measured points, move, rotate.
 */
export const DIMENSION_RENDERER: BoxedAnnotationRenderer = {
  id: "dimension",
  matches: (annotation) => annotation.type === PdfAnnotationSubtype.LINE && markupKindOf(annotation) === "length",
  render: (props) => <DimensionAnnotation {...props} />,
  vertexConfig: {
    extractVertices: (annotation) => (annotation.type === PdfAnnotationSubtype.LINE ? [annotation.linePoints.start, annotation.linePoints.end] : []),
    transformAnnotation: (annotation, vertices) => ({ ...annotation, linePoints: { start: vertices[0], end: vertices[1] } }),
  },
  interactionDefaults: { isDraggable: true, isResizable: false, isRotatable: true },
  useAppearanceStream: false,
};
