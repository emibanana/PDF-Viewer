import { useEffect, useRef, type PointerEvent } from "react";
import { useDocumentState } from "@embedpdf/core/react";
import { useAnnotation } from "@embedpdf/plugin-annotation/react";
import { CROP_HANDLES, clientDeltaToPagePoints, dragCrop, type CropHandle } from "@editor/services/markups/imageCropDrag";
import {
  cancelImageCrop,
  commitImageCrop,
  setImageCropDraft,
  stopImageCrop,
  useImageCropMode,
  type ImageCropMode,
} from "@editor/services/markups/imageCropStore";
import { croppedRect, getImageEdit, uncroppedRect, type ImageCrop, type PageRect } from "@editor/services/markups/imageMarkup";
import { normalizeTurns, type QuarterTurns } from "@editor/services/markups/pageGeometry";

const HANDLE_FRACTION: Record<CropHandle, { x: number; y: number }> = {
  nw: { x: 0, y: 0 },
  n: { x: 0.5, y: 0 },
  ne: { x: 1, y: 0 },
  e: { x: 1, y: 0.5 },
  se: { x: 1, y: 1 },
  s: { x: 0.5, y: 1 },
  sw: { x: 0, y: 1 },
  w: { x: 0, y: 0.5 },
};

/** The resize cursor for a handle of the unrotated page, as it points on screen. */
function cursorFor(handle: CropHandle, turns: QuarterTurns): string {
  const swapped = turns % 2 === 1;
  if (handle.length === 1) return (handle === "n" || handle === "s") !== swapped ? "ns-resize" : "ew-resize";
  return (handle === "nw" || handle === "se") !== swapped ? "nwse-resize" : "nesw-resize";
}

interface Drag {
  handle: CropHandle;
  pointerId: number;
  client: { x: number; y: number };
  crop: ImageCrop;
}

function typingTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
}

function CropFrame({
  mode,
  full,
  zoom,
  turns,
}: {
  mode: ImageCropMode;
  full: PageRect;
  zoom: number;
  turns: QuarterTurns;
}) {
  const drag = useRef<Drag | null>(null);
  const crop = mode.draft ?? getImageEdit(mode.annotationId).crop;
  const kept = croppedRect(full, crop);
  const px = (rect: PageRect) => ({
    x: rect.origin.x * zoom,
    y: rect.origin.y * zoom,
    width: rect.size.width * zoom,
    height: rect.size.height * zoom,
  });
  const outer = px(full);
  const inner = px(kept);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.key !== "Enter" && event.key !== "Escape") || typingTarget(event.target)) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Enter") stopImageCrop();
      else void cancelImageCrop();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  const draggedCrop = (event: PointerEvent, current: Drag): ImageCrop => {
    const delta = clientDeltaToPagePoints(
      { x: event.clientX - current.client.x, y: event.clientY - current.client.y },
      turns,
      zoom,
    );
    return dragCrop(current.crop, current.handle, delta, full.size);
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>, handle: CropHandle) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { handle, pointerId: event.pointerId, client: { x: event.clientX, y: event.clientY }, crop };
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (current?.pointerId === event.pointerId) setImageCropDraft(draggedCrop(event, current));
  };
  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (current?.pointerId !== event.pointerId) return;
    drag.current = null;
    event.currentTarget.releasePointerCapture(event.pointerId);
    const next = draggedCrop(event, current);
    setImageCropDraft(next);
    void commitImageCrop(next);
  };

  return (
    <div className="image-crop-overlay" data-testid="image-crop-overlay">
      <svg className="image-crop-overlay__svg" aria-hidden>
        <path
          className="image-crop-overlay__dim"
          fillRule="evenodd"
          d={`M${outer.x} ${outer.y}h${outer.width}v${outer.height}h${-outer.width}z M${inner.x} ${inner.y}h${inner.width}v${inner.height}h${-inner.width}z`}
        />
        <rect className="image-crop-overlay__full" x={outer.x} y={outer.y} width={outer.width} height={outer.height} />
        <rect className="image-crop-overlay__kept" x={inner.x} y={inner.y} width={inner.width} height={inner.height} />
      </svg>
      {CROP_HANDLES.map((handle) => (
        <div
          key={handle}
          className="image-crop-overlay__handle"
          data-testid={`image-crop-handle-${handle}`}
          style={{
            left: inner.x + inner.width * HANDLE_FRACTION[handle].x,
            top: inner.y + inner.height * HANDLE_FRACTION[handle].y,
            cursor: cursorFor(handle, turns),
          }}
          onPointerDown={(event) => onPointerDown(event, handle)}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        />
      ))}
    </div>
  );
}

/**
 * Crop handles over the image markup being cropped (see `imageCropStore`), in the page's
 * unrotated space like the calibration overlay, so the page's CSS rotation turns it along with
 * the picture. Dragging redraws the dimmed cut-away part and the handles at once; the picture
 * itself is rebuilt once, when the pointer is released. Enter keeps the crop, Esc restores the
 * one the mode began with.
 */
export function ImageCropOverlay({ documentId, pageIndex }: { documentId: string; pageIndex: number }) {
  const mode = useImageCropMode();
  const { state } = useAnnotation(documentId);
  const documentState = useDocumentState(documentId);
  const zoom = documentState?.scale ?? 1;
  const turns = normalizeTurns((documentState?.document?.pages?.[pageIndex]?.rotation ?? 0) + (documentState?.rotation ?? 0));
  if (!mode || !state) return null;

  const uid = (state.pages[pageIndex] ?? []).find((candidate) => state.byUid[candidate]?.object.id === mode.annotationId);
  const tracked = uid ? state.byUid[uid] : undefined;
  if (!uid || !tracked || tracked.commitState === "deleted" || !state.selectedUids?.includes(uid)) return null;
  const full = uncroppedRect(tracked.object.rect, getImageEdit(mode.annotationId).crop);
  return <CropFrame mode={mode} full={full} zoom={zoom} turns={turns} />;
}
