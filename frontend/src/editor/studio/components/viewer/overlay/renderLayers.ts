import type { PDFDocumentProxy } from "pdfjs-dist";
import { ADDED_COLOUR, REMOVED_COLOUR, compositeOverlay } from "@editor/services/overlay/overlayComposite";

/**
 * Cap on a composite's pixels. The per-pixel pass runs on the main thread and takes about
 * 10 ms per million pixels; past this a slider drag stutters, and the bitmap is upscaled instead.
 */
const MAX_PIXELS = 6_000_000;

/** One page to draw: `rotation` is added to the page's own, in degrees. */
export interface PageSpec {
  pdf: PDFDocumentProxy;
  /** 1-based. */
  page: number;
  rotation: number;
}

/** A page drawn to fit inside the frame, centred. `scale` is bitmap pixels per PDF point. */
export interface Layer {
  canvas: HTMLCanvasElement;
  x: number;
  y: number;
  scale: number;
}

export function releaseCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 0;
  canvas.height = 0;
}

export function paperCanvas(width: number, height: number): CanvasRenderingContext2D {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("No 2D context");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, width, height);
  return context;
}

/** The bitmap size for a frame drawn `cssWidth` by `cssHeight`, at device resolution up to {@link MAX_PIXELS}. */
export function framePixels(cssWidth: number, cssHeight: number, ratio: number): { width: number; height: number } {
  let width = cssWidth * ratio;
  let height = cssHeight * ratio;
  const over = (width * height) / MAX_PIXELS;
  if (over > 1) {
    width /= Math.sqrt(over);
    height /= Math.sqrt(over);
  }
  return { width: Math.max(1, Math.floor(width)), height: Math.max(1, Math.floor(height)) };
}

/** The page's size at scale 1 as it is shown, rotation included. */
export async function pageSizeOf(spec: PageSpec): Promise<{ width: number; height: number }> {
  const page = await spec.pdf.getPage(spec.page);
  const viewport = page.getViewport({ scale: 1, rotation: (page.rotate + spec.rotation) % 360 });
  return { width: viewport.width, height: viewport.height };
}

/**
 * Draws the page scaled to fit inside the frame and centred, so a sheet of another size (A3 over
 * A4) lands on the same area. The caller releases the returned canvas.
 */
export async function renderFitted(
  spec: PageSpec,
  frameWidth: number,
  frameHeight: number,
  track: (cancel: () => void) => void,
): Promise<Layer> {
  const page = await spec.pdf.getPage(spec.page);
  const rotation = (page.rotate + spec.rotation) % 360;
  const natural = page.getViewport({ scale: 1, rotation });
  const scale = Math.min(frameWidth / natural.width, frameHeight / natural.height);
  const viewport = page.getViewport({ scale, rotation });
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("No 2D context");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  const task = page.render({ canvasContext: context, viewport, canvas });
  track(() => task.cancel());
  try {
    await task.promise;
  } finally {
    page.cleanup();
  }
  return { canvas, x: (frameWidth - canvas.width) / 2, y: (frameHeight - canvas.height) / 2, scale };
}

/** The page on white paper as pixels; plain paper for a null `spec`. */
export async function flattenFitted(
  spec: PageSpec | null,
  width: number,
  height: number,
  track: (cancel: () => void) => void,
): Promise<ImageData> {
  const paper = paperCanvas(width, height);
  try {
    if (spec) {
      const layer = await renderFitted(spec, width, height, track);
      paper.drawImage(layer.canvas, layer.x, layer.y);
      releaseCanvas(layer.canvas);
    }
    return paper.getImageData(0, 0, width, height);
  } finally {
    releaseCanvas(paper.canvas);
  }
}

/**
 * Draws what differs between two pages into `target`: ink only in `from` is
 * {@link REMOVED_COLOUR}, ink only in `to` is {@link ADDED_COLOUR}. A null side counts as blank.
 */
export async function drawDifference(
  target: HTMLCanvasElement,
  from: PageSpec | null,
  to: PageSpec | null,
  track: (cancel: () => void) => void,
): Promise<void> {
  const { width, height } = target;
  const fromPixels = await flattenFitted(from, width, height, track);
  const toPixels = await flattenFitted(to, width, height, track);
  const context = target.getContext("2d");
  if (!context) return;
  const out = context.createImageData(width, height);
  compositeOverlay(fromPixels.data, toPixels.data, out.data, {
    mode: "changes",
    oldColour: REMOVED_COLOUR,
    newColour: ADDED_COLOUR,
    oldWeight: 1,
    newWeight: 1,
  });
  context.putImageData(out, 0, 0);
}
