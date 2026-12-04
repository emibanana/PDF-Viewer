import { useEffect, useState } from "react";
import {
  useAnnotationCapability,
  type BoxedAnnotationRenderer,
} from "@embedpdf/plugin-annotation/react";
import { ignore, PdfAnnotationSubtype, PdfErrorCode } from "@embedpdf/models";
import type { PdfAnnotationObject } from "@embedpdf/models";

/**
 * Stamp renderer that rasterises only once the zoom has settled.
 *
 * Stamps (images, signatures) are the one annotation type PDFium has to
 * rasterise, and the plugin's own renderer does it again for every scale it is
 * handed, so a zoom glide queued a render per frame. The bitmap on screen is
 * kept and stretched to the annotation's box until the settled one arrives.
 */

const SETTLE_MS = 200;

function useSettledValue(value: number): number {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [value]);
  return settled;
}

interface SettledStampProps {
  documentId: string;
  pageIndex: number;
  annotation: PdfAnnotationObject;
  scale: number;
}

function SettledStampImage({
  documentId,
  pageIndex,
  annotation,
  scale,
}: SettledStampProps) {
  const { provides: annotationCapability } = useAnnotationCapability();
  const renderScale = useSettledValue(scale);
  const [url, setUrl] = useState<string | null>(null);
  const unrotated = !!annotation.rotation && !!annotation.unrotatedRect;
  const { width, height } = annotation.rect.size;

  useEffect(() => {
    if (!annotationCapability) return undefined;
    const task = annotationCapability.forDocument(documentId).renderAnnotation({
      pageIndex,
      annotation,
      options: {
        scaleFactor: renderScale,
        dpr: window.devicePixelRatio,
        unrotated,
      },
    });
    task.wait((blob) => setUrl(URL.createObjectURL(blob)), ignore);
    return () => {
      task.abort({
        code: PdfErrorCode.Cancelled,
        message: "canceled render task",
      });
    };
    // `annotation` is a fresh object per render; id and size are what change the bitmap.
  }, [
    annotationCapability,
    documentId,
    pageIndex,
    renderScale,
    unrotated,
    annotation.id,
    width,
    height,
  ]);

  // The previous blob is released only after the image has switched to the new one.
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );

  if (!url) return null;
  return (
    <img
      src={url}
      alt=""
      draggable={false}
      style={{ width: "100%", height: "100%", display: "block" }}
    />
  );
}

export const SETTLED_STAMP_RENDERER: BoxedAnnotationRenderer = {
  id: "stamp",
  matches: (annotation) => annotation.type === PdfAnnotationSubtype.STAMP,
  matchesPreview: (preview) => preview.type === PdfAnnotationSubtype.STAMP,
  render: ({
    annotation,
    isSelected,
    documentId,
    pageIndex,
    scale,
    onClick,
  }) => (
    <div
      style={{
        position: "absolute",
        width: "100%",
        height: "100%",
        zIndex: 2,
        pointerEvents: !onClick ? "none" : isSelected ? "none" : "auto",
        cursor: onClick ? "pointer" : "default",
      }}
      onPointerDown={onClick}
    >
      <SettledStampImage
        documentId={documentId}
        pageIndex={pageIndex}
        annotation={annotation.object}
        scale={scale}
      />
    </div>
  ),
  renderPreview: ({ data }) => {
    const { ghostUrl, pageRotation } = data as {
      ghostUrl: string;
      pageRotation: number;
    };
    const rotationDeg = ((4 - pageRotation) % 4) * 90 || 0;
    return (
      <img
        src={ghostUrl}
        alt=""
        style={{
          width: "100%",
          height: "100%",
          opacity: 0.6,
          objectFit: "contain",
          pointerEvents: "none",
          transform: rotationDeg ? `rotate(${rotationDeg}deg)` : undefined,
        }}
      />
    );
  },
  useAppearanceStream: false,
  interactionDefaults: {
    isDraggable: true,
    isResizable: true,
    isRotatable: true,
  },
};
