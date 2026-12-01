import { PdfAnnotationSubtype, uuidV4, type PdfAnnotationObject } from "@embedpdf/models";
import {
  createMarkup,
  deleteMarkups,
  findMarkup,
  renderMarkupBitmap,
  selectMarkup,
} from "@editor/services/markups/markupController";

/** Fractions of the whole picture cut from each side. */
export interface ImageCrop {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface ImageEdit {
  crop: ImageCrop;
  /** Points on the page; 0 draws no border. */
  borderWidth: number;
  borderColor: string;
  opacity: number;
}

export interface PageRect {
  origin: { x: number; y: number };
  size: { width: number; height: number };
}

export const NO_CROP: ImageCrop = { left: 0, top: 0, right: 0, bottom: 0 };
export const NO_IMAGE_EDIT: ImageEdit = { crop: NO_CROP, borderWidth: 0, borderColor: "#000000", opacity: 1 };

/** Opposite sides may together cut at most this much, so something of the picture is always left. */
const MAX_CROP_PAIR = 0.9;
export const MIN_IMAGE_OPACITY = 0.1;
export const MAX_BORDER_WIDTH = 50;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));

function clampPair(first: number, second: number, changed: "first" | "second"): [number, number] {
  const a = clamp(first, 0, MAX_CROP_PAIR);
  const b = clamp(second, 0, MAX_CROP_PAIR);
  if (a + b <= MAX_CROP_PAIR) return [a, b];
  return changed === "first" ? [a, MAX_CROP_PAIR - a] : [MAX_CROP_PAIR - b, b];
}

/** `crop` made valid; when a pair is too large, the side named by `changed` keeps its value and the other gives way. */
export function clampCrop(crop: ImageCrop, changed?: keyof ImageCrop): ImageCrop {
  const [left, right] = clampPair(crop.left, crop.right, changed === "right" ? "second" : "first");
  const [top, bottom] = clampPair(crop.top, crop.bottom, changed === "bottom" ? "second" : "first");
  return { left, top, right, bottom };
}

/** `edit` with `patch` applied and every field kept in range. */
export function mergeImageEdit(edit: ImageEdit, patch: Partial<ImageEdit> & { cropSide?: keyof ImageCrop }): ImageEdit {
  const { cropSide, ...fields } = patch;
  const merged = { ...edit, ...fields };
  return {
    crop: clampCrop(merged.crop, cropSide),
    borderWidth: clamp(merged.borderWidth, 0, MAX_BORDER_WIDTH),
    borderColor: merged.borderColor,
    opacity: clamp(merged.opacity, MIN_IMAGE_OPACITY, 1),
  };
}

/** The part of the whole picture's box that remains after `crop`; it keeps the picture's scale and position. */
export function croppedRect(full: PageRect, crop: ImageCrop): PageRect {
  const { width, height } = full.size;
  return {
    origin: { x: full.origin.x + crop.left * width, y: full.origin.y + crop.top * height },
    size: { width: width * (1 - crop.left - crop.right), height: height * (1 - crop.top - crop.bottom) },
  };
}

/** The box the whole picture would fill, given the box of what remains after `crop`: the inverse of {@link croppedRect}. */
export function uncroppedRect(rect: PageRect, crop: ImageCrop): PageRect {
  const width = rect.size.width / (1 - crop.left - crop.right);
  const height = rect.size.height / (1 - crop.top - crop.bottom);
  return { origin: { x: rect.origin.x - crop.left * width, y: rect.origin.y - crop.top * height }, size: { width, height } };
}

/** A box of the same width and top-left corner as `full` whose height matches a picture of `naturalWidth` x `naturalHeight`. */
export function refittedRect(full: PageRect, naturalWidth: number, naturalHeight: number): PageRect {
  const width = full.size.width;
  return { origin: full.origin, size: { width, height: (width * naturalHeight) / naturalWidth } };
}

/** What an edit session remembers of a picture: the uncropped, unframed original, so edits never compound. Its box is not kept: it is read back from the markup, so moving or resizing it between edits is respected. */
interface ImageSession {
  source: Blob;
  edit: ImageEdit;
}

const MAX_SESSIONS = 40;
const sessions = new Map<string, ImageSession>();

function remember(id: string, session: ImageSession): void {
  sessions.delete(id);
  sessions.set(id, session);
  while (sessions.size > MAX_SESSIONS) {
    const oldest = sessions.keys().next().value;
    if (oldest === undefined) break;
    sessions.delete(oldest);
  }
}

/** The border, opacity and crop currently baked into this image markup; defaults for one this session has not edited. */
export function getImageEdit(annotationId: string): ImageEdit {
  return sessions.get(annotationId)?.edit ?? NO_IMAGE_EDIT;
}

export function isImageMarkup(annotation: { type: PdfAnnotationSubtype }): boolean {
  return annotation.type === PdfAnnotationSubtype.STAMP;
}

/** Pixel width and height up to which a picture taken from the engine is rendered. */
const MAX_SOURCE_PIXELS = 2400;

async function decode(blob: Blob): Promise<ImageBitmap> {
  return createImageBitmap(blob);
}

/** Draws `source` cropped, faded and framed at `pxPerPoint`, as a PNG. */
async function bake(source: Blob, fullRect: PageRect, edit: ImageEdit): Promise<Blob> {
  const bitmap = await decode(source);
  try {
    const pxPerPoint = bitmap.width / fullRect.size.width;
    const sx = Math.round(edit.crop.left * bitmap.width);
    const sy = Math.round(edit.crop.top * bitmap.height);
    const sw = Math.max(1, Math.round(bitmap.width * (1 - edit.crop.left - edit.crop.right)));
    const sh = Math.max(1, Math.round(bitmap.height * (1 - edit.crop.top - edit.crop.bottom)));
    const canvas = document.createElement("canvas");
    canvas.width = sw;
    canvas.height = sh;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("no canvas");
    context.globalAlpha = edit.opacity;
    context.drawImage(bitmap, sx, sy, sw, sh, 0, 0, sw, sh);
    if (edit.borderWidth > 0) {
      const line = Math.min(edit.borderWidth * pxPerPoint, Math.min(sw, sh) / 2);
      context.strokeStyle = edit.borderColor;
      context.lineWidth = line;
      context.strokeRect(line / 2, line / 2, sw - line, sh - line);
    }
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("no image"))), "image/png"),
    );
  } finally {
    bitmap.close();
  }
}

const STALE_PICTURE_FIELDS = ["imageSrc", "data", "appearance", "imageData", "rotation", "unrotatedRect"] as const;

/** The stamp for `session`, as a new markup replacing `annotation`, selected afterwards. */
async function rebuild(annotation: PdfAnnotationObject, session: ImageSession, fullRect: PageRect): Promise<string | null> {
  const picture = await bake(session.source, fullRect, session.edit);
  const next: Record<string, unknown> = { ...annotation };
  for (const field of STALE_PICTURE_FIELDS) delete next[field];
  if (typeof next.contents === "string" && next.contents.startsWith("data:")) next.contents = "";
  const id = uuidV4();
  Object.assign(next, { id, rect: croppedRect(fullRect, session.edit.crop), modified: new Date() });
  deleteMarkups([{ pageIndex: annotation.pageIndex, id: annotation.id }]);
  const ok = createMarkup(annotation.pageIndex, next, {
    data: await picture.arrayBuffer(),
    mimeType: "image/png",
  });
  if (!ok) return null;
  remember(id, session);
  sessions.delete(annotation.id);
  selectMarkup(annotation.pageIndex, id);
  return id;
}

/** The session for a markup: what this editing run remembers, else its current picture taken from the engine as the original. */
async function sessionFor(annotation: PdfAnnotationObject): Promise<ImageSession | null> {
  const known = sessions.get(annotation.id);
  if (known) return known;
  const { width, height } = annotation.rect.size;
  const scale = Math.min(8, Math.max(2, MAX_SOURCE_PIXELS / Math.max(width, height, 1)));
  const source = await renderMarkupBitmap(annotation, scale);
  return source ? { source, edit: NO_IMAGE_EDIT } : null;
}

let queue: Promise<unknown> = Promise.resolve();

/** Edits run one after another: each replaces the markup the previous one produced. */
function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.catch(() => undefined);
  return run;
}

/**
 * Applies a border, opacity or crop change to an image markup. The picture is redrawn with the
 * change and put in place of the markup as a new one (so the id changes), which is what makes
 * the change show in every PDF viewer. Resolves to the new id, or null when nothing was done.
 */
export function updateImageMarkup(
  annotationId: string,
  patch: Partial<ImageEdit> & { cropSide?: keyof ImageCrop },
): Promise<string | null> {
  return enqueue(async () => {
    const annotation = findMarkup(annotationId);
    if (!annotation || !isImageMarkup(annotation)) return null;
    const session = await sessionFor(annotation);
    if (!session) return null;
    const fullRect = uncroppedRect(annotation.rect, session.edit.crop);
    return rebuild(annotation, { ...session, edit: mergeImageEdit(session.edit, patch) }, fullRect);
  });
}

/** Puts a different picture in the markup's place, keeping its width, corner, border and opacity; the crop is reset. */
export function replaceImageMarkup(annotationId: string, picture: Blob): Promise<string | null> {
  return enqueue(async () => {
    const annotation = findMarkup(annotationId);
    if (!annotation || !isImageMarkup(annotation)) return null;
    const session = await sessionFor(annotation);
    if (!session) return null;
    const bitmap = await decode(picture);
    const fullRect = refittedRect(uncroppedRect(annotation.rect, session.edit.crop), bitmap.width, bitmap.height);
    bitmap.close();
    return rebuild(annotation, { source: picture, edit: { ...session.edit, crop: NO_CROP } }, fullRect);
  });
}
