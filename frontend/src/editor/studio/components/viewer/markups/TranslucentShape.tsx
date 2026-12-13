import {
  PdfAnnotationBorderStyle,
  PdfAnnotationSubtype,
  type PdfAnnotationObject,
  type PdfCircleAnnoObject,
  type PdfPolygonAnnoObject,
  type PdfSquareAnnoObject,
} from "@embedpdf/models";
import type { AnnotationRendererProps, BoxedAnnotationRenderer } from "@embedpdf/plugin-annotation/react";
import { fillOpacityOf } from "@editor/services/markups/fillOpacity";

type Shape = PdfPolygonAnnoObject | PdfSquareAnnoObject | PdfCircleAnnoObject;

/**
 * A polygon, rectangle or ellipse whose fill is see-through while its outline is not. The plugin's
 * own shapes have one opacity for both.
 */
function TranslucentShape({ currentObject, isSelected, scale, onClick }: AnnotationRendererProps) {
  const shape = currentObject as Shape;
  const { origin, size } = shape.rect;
  const width = shape.strokeWidth ?? 1;
  const paint = {
    fill: shape.color,
    fillOpacity: fillOpacityOf(shape) ?? 1,
    stroke: shape.strokeColor ?? shape.color,
    strokeWidth: width,
    strokeDasharray: shape.strokeStyle === PdfAnnotationBorderStyle.DASHED ? shape.strokeDashArray?.join(",") : undefined,
    onPointerDown: onClick,
    style: {
      cursor: isSelected ? "move" : "pointer",
      pointerEvents: !onClick || isSelected ? ("none" as const) : ("visible" as const),
    },
  };
  return (
    <svg
      data-testid="translucent-shape"
      width={size.width * scale}
      height={size.height * scale}
      viewBox={`0 0 ${size.width} ${size.height}`}
      style={{
        position: "absolute",
        overflow: "visible",
        pointerEvents: "none",
        zIndex: 2,
      }}
    >
      <g opacity={shape.opacity}>
        {shape.type === PdfAnnotationSubtype.POLYGON ? (
          <polygon points={shape.vertices.map((p) => `${p.x - origin.x},${p.y - origin.y}`).join(" ")} {...paint} />
        ) : shape.type === PdfAnnotationSubtype.CIRCLE ? (
          <ellipse
            cx={size.width / 2}
            cy={size.height / 2}
            rx={Math.max(0, (size.width - width) / 2)}
            ry={Math.max(0, (size.height - width) / 2)}
            {...paint}
          />
        ) : (
          <rect
            x={width / 2}
            y={width / 2}
            width={Math.max(0, size.width - width)}
            height={Math.max(0, size.height - width)}
            {...paint}
          />
        )}
      </g>
    </svg>
  );
}

function isTranslucent(annotation: PdfAnnotationObject, subtype: PdfAnnotationSubtype): boolean {
  if (annotation.type !== subtype) return false;
  const shape = annotation as Shape;
  const opacity = fillOpacityOf(shape);
  return !shape.cloudyBorderIntensity && !!shape.color && shape.color !== "transparent" && opacity !== null && opacity < 1;
}

const shared = {
  render: (props: AnnotationRendererProps) => <TranslucentShape {...props} />,
  useAppearanceStream: false,
};

export const TRANSLUCENT_SHAPE_RENDERERS: BoxedAnnotationRenderer[] = [
  {
    ...shared,
    id: "studio-translucent-polygon",
    matches: (annotation) => isTranslucent(annotation, PdfAnnotationSubtype.POLYGON),
    vertexConfig: {
      extractVertices: (annotation) => (annotation as PdfPolygonAnnoObject).vertices,
      transformAnnotation: (annotation, vertices) => ({ ...annotation, vertices }) as PdfAnnotationObject,
    },
    interactionDefaults: {
      isDraggable: true,
      isResizable: false,
      isRotatable: true,
    },
  },
  ...[PdfAnnotationSubtype.SQUARE, PdfAnnotationSubtype.CIRCLE].map((subtype) => ({
    ...shared,
    id: `studio-translucent-${subtype}`,
    matches: (annotation: PdfAnnotationObject) => isTranslucent(annotation, subtype),
    interactionDefaults: {
      isDraggable: true,
      isResizable: true,
      isRotatable: true,
    },
  })),
];
