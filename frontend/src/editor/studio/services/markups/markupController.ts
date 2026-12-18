import type { AnnotationCapability, AnnotationTransferItem, TrackedAnnotation } from "@embedpdf/plugin-annotation";
import type { ScrollCapability } from "@embedpdf/plugin-scroll";
import type { RedactionCapability } from "@embedpdf/plugin-redaction";
import { PdfAnnotationSubtype, PdfBlendMode, uuidV4, type PdfAnnotationObject } from "@embedpdf/models";
import { isCloudToolId, type CloudToolId } from "@editor/services/markups/cloudModel";
import { isMeasureToolId, type MeasureToolId } from "@editor/services/markups/markupModel";
import { setMarkupsUi } from "@editor/services/markups/markupsUiStore";
import { cancelCalibration } from "@editor/services/markups/calibrateStore";

/**
 * The open document's annotation and scroll plugins, bound by `useMarkupTools` while the viewer
 * has annotations on. Everything here is a no-op or returns an empty result when nothing is
 * bound, so panels can call it without checking whether a document is open.
 */
interface BoundPlugins {
  annotation: AnnotationCapability;
  scroll: ScrollCapability | null;
  redaction?: RedactionCapability | null;
}

let bound: BoundPlugins | null = null;
let stopAnnotationState: (() => void) | null = null;

const EMPTY_SELECTION: readonly string[] = [];
let annotationsVersion = 0;
let selection: readonly string[] = EMPTY_SELECTION;
let lastSeenByUid: unknown = null;
let pendingNotify: (() => void) | null = null;
const annotationListeners = new Set<() => void>();

function sameIds(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, index) => id === b[index]);
}

function flushAnnotationListeners(): void {
  pendingNotify = null;
  for (const listener of [...annotationListeners]) listener();
}

/**
 * Listeners are told at most once per frame: a drag fires a plugin state change per pointer
 * move, and the Markups List rebuilds every row on each notification.
 */
function scheduleAnnotationNotify(): void {
  if (pendingNotify) return;
  if (typeof requestAnimationFrame === "function") {
    const handle = requestAnimationFrame(flushAnnotationListeners);
    pendingNotify = () => cancelAnimationFrame(handle);
  } else {
    const handle = setTimeout(flushAnnotationListeners, 16);
    pendingNotify = () => clearTimeout(handle);
  }
}

/**
 * The UI store mirrors the armed tool and the selection through plugin events, and a document
 * switch destroys the old plugin without firing one. Binding therefore re-reads both from the
 * plugin, so a button never shows a tool armed that the new document does not have.
 */
function mirrorPluginUi(plugins: BoundPlugins | null): void {
  let armedToolId: string | null = null;
  let selectedAnnotationId: string | null = null;
  let selectedPageIndex: number | null = null;
  try {
    armedToolId = plugins?.annotation.getActiveTool?.()?.id ?? null;
    const selected = plugins?.annotation.getSelectedAnnotation?.() ?? null;
    selectedAnnotationId = selected?.object.id ?? null;
    selectedPageIndex = selected?.object.pageIndex ?? null;
  } catch {
    // The plugin has no document yet, so nothing is armed or selected.
  }
  setMarkupsUi({ armedToolId, selectedAnnotationId, selectedPageIndex });
}

export function bindMarkupController(plugins: BoundPlugins | null): void {
  stopAnnotationState?.();
  stopAnnotationState = null;
  bound = plugins;
  mirrorPluginUi(plugins);
  if (!plugins) cancelCalibration();
  lastSeenByUid = null;
  selection = EMPTY_SELECTION;
  annotationsVersion++;
  if (plugins) {
    stopAnnotationState =
      plugins.annotation.onStateChange(({ state }) => {
        const nextSelection = state.selectedUids ?? EMPTY_SELECTION;
        const selectionChanged = !sameIds(nextSelection, selection);
        const annotationsChanged = state.byUid !== lastSeenByUid;
        if (!selectionChanged && !annotationsChanged) return;
        lastSeenByUid = state.byUid;
        if (selectionChanged) selection = nextSelection.length === 0 ? EMPTY_SELECTION : [...nextSelection];
        if (annotationsChanged) annotationsVersion++;
        scheduleAnnotationNotify();
      }) ?? null;
  }
  pendingNotify?.();
  flushAnnotationListeners();
}

/**
 * Subscribes to changes of the bound document's annotations or selection, and to the document
 * being bound or unbound. Pair with {@link getMarkupAnnotationsVersion} and
 * {@link getMarkupSelection} in `useSyncExternalStore`.
 */
export function subscribeMarkupAnnotations(listener: () => void): () => void {
  annotationListeners.add(listener);
  return () => {
    annotationListeners.delete(listener);
  };
}

/** Changes whenever an annotation was added, edited or removed, or another document was bound. */
export function getMarkupAnnotationsVersion(): number {
  return annotationsVersion;
}

/** The ids of the annotations the viewer has selected; the same array until the selection changes. */
export function getMarkupSelection(): readonly string[] {
  return selection;
}

export function isMarkupControllerReady(): boolean {
  return bound !== null;
}

/** Arms a measurement or cloud tool so the next clicks on a page draw it; it stays armed after each markup. Null disarms. */
export function armMeasureTool(toolId: MeasureToolId | CloudToolId | null): void {
  if (!bound) return;
  bound.annotation.setActiveTool(null);
  if (toolId) bound.annotation.setActiveTool(toolId);
  setMarkupsUi({ armedToolId: toolId });
}

export function disarmTool(): void {
  armMeasureTool(null);
}

/**
 * Arms any tool the annotation plugin has (a core markup tool, a measurement or a cloud), or
 * disarms with null. Returns false when the open document has no such tool.
 */
export function armAnyTool(toolId: string | null): boolean {
  if (!bound) return false;
  if (toolId && !bound.annotation.getTool(toolId)) return false;
  bound.annotation.setActiveTool(null);
  if (toolId) bound.annotation.setActiveTool(toolId);
  setMarkupsUi({ armedToolId: toolId });
  return true;
}

/** The armed tool's id as the plugin has it, which also covers tools armed from the Annotate panel. */
export function activeToolId(): string | null {
  try {
    return bound?.annotation.getActiveTool?.()?.id ?? null;
  } catch {
    return null;
  }
}

/** Tool ids whose own behaviour disarms after one markup; tool lock turned that off and keeps them to restore it. */
const unlockedTools = new Set<string>();

/**
 * With `locked`, every tool stays armed after each markup it draws (Revu's tool lock); without,
 * each tool goes back to its own behaviour. Re-run on bind, since a new document has new tools.
 */
export function applyToolLock(locked: boolean): void {
  if (!bound) return;
  const api = bound.annotation;
  for (const tool of api.getTools()) {
    const behavior = (tool as { behavior?: Record<string, unknown> }).behavior ?? {};
    if (locked && behavior.deactivateToolAfterCreate === true) {
      unlockedTools.add(tool.id);
      api.addTool({ ...tool, behavior: { ...behavior, deactivateToolAfterCreate: false } });
    } else if (!locked && unlockedTools.has(tool.id)) {
      api.addTool({ ...tool, behavior: { ...behavior, deactivateToolAfterCreate: true } });
    }
  }
  if (!locked) unlockedTools.clear();
}

/** True while a measurement or cloud tool is armed: the tools Esc stops and that draw over existing markups. */
export function isMeasureToolArmed(armedToolId: string | null): armedToolId is MeasureToolId | CloudToolId {
  return isMeasureToolId(armedToolId) || isCloudToolId(armedToolId);
}

/** Every annotation of the open document that has not been deleted, in the plugin's order. */
export function listAnnotations(): TrackedAnnotation[] {
  if (!bound) return [];
  try {
    return bound.annotation.getAnnotations().filter((tracked) => tracked.commitState !== "deleted");
  } catch {
    return [];
  }
}

/** Brings the annotation to the middle of the viewport. */
export function scrollToMarkup(pageIndex: number, annotationId: string): void {
  if (!bound?.scroll) return;
  const tracked = bound.annotation.getAnnotationById(annotationId);
  const rect = tracked?.object.rect;
  try {
    bound.scroll.scrollToPage({
      pageNumber: pageIndex + 1,
      pageCoordinates: rect ? { x: rect.origin.x + rect.size.width / 2, y: rect.origin.y + rect.size.height / 2 } : undefined,
      alignX: 50,
      alignY: 50,
      behavior: "instant",
    });
  } catch {
    // The layout is not ready (no document yet); there is nothing to scroll.
  }
}

let scrollFrame = 0;

/**
 * Selects an annotation, and with `scroll` brings it into view. Selecting does not disarm a tool.
 * The scroll waits for the next frame and only the latest request runs, so stepping quickly
 * through the Markups List does not queue a page scroll and re-render per key press.
 */
export function selectMarkup(pageIndex: number, annotationId: string, options: { scroll?: boolean } = {}): void {
  if (!bound) return;
  bound.annotation.selectAnnotation(pageIndex, annotationId);
  setMarkupsUi({ selectedAnnotationId: annotationId, selectedPageIndex: pageIndex });
  if (!options.scroll) return;
  if (typeof requestAnimationFrame !== "function") {
    scrollToMarkup(pageIndex, annotationId);
    return;
  }
  cancelAnimationFrame(scrollFrame);
  scrollFrame = requestAnimationFrame(() => scrollToMarkup(pageIndex, annotationId));
}

export function deselectMarkup(): void {
  bound?.annotation.deselectAnnotation();
}

/** Applies a property patch through the plugin, so it is undoable and marks the document changed. */
export function updateMarkup(pageIndex: number, annotationId: string, patch: Partial<PdfAnnotationObject>): void {
  bound?.annotation.updateAnnotation(pageIndex, annotationId, patch);
}

export function deleteMarkups(items: { pageIndex: number; id: string }[]): void {
  if (items.length > 0) bound?.annotation.deleteAnnotations(items);
}

/** Adds the annotation to the selection, or removes it when already selected. */
export function toggleMarkupSelection(pageIndex: number, annotationId: string): void {
  bound?.annotation.toggleSelection(pageIndex, annotationId);
}

/** Replaces the selection with exactly these annotations. */
export function setMarkupSelection(annotationIds: string[]): void {
  bound?.annotation.setSelection(annotationIds);
}

/** Applies several property patches as one undo step. */
export function updateMarkups(patches: { pageIndex: number; id: string; patch: Partial<PdfAnnotationObject> }[]): void {
  if (patches.length > 0) bound?.annotation.updateAnnotations(patches);
}

export type TextMarkupKind = "highlight" | "underline" | "strikeout" | "redact";

/** A text hit on one page, as rectangles in page points (y down). */
export interface TextMarkupTarget {
  pageIndex: number;
  rects: { x: number; y: number; width: number; height: number }[];
}

const TEXT_MARKUP_STYLE: Record<TextMarkupKind, { subtype: PdfAnnotationSubtype; color: string }> = {
  highlight: { subtype: PdfAnnotationSubtype.HIGHLIGHT, color: "#FFCD45" },
  underline: { subtype: PdfAnnotationSubtype.UNDERLINE, color: "#E44234" },
  strikeout: { subtype: PdfAnnotationSubtype.STRIKEOUT, color: "#E44234" },
  redact: { subtype: PdfAnnotationSubtype.REDACT, color: "#000000" },
};

/** Search rectangles are placed by proportion of the text run, so a redaction is widened to cover whole glyphs. */
const REDACT_PADDING = 1.5;

function boundingRect(rects: { origin: { x: number; y: number }; size: { width: number; height: number } }[]) {
  const left = Math.min(...rects.map((r) => r.origin.x));
  const top = Math.min(...rects.map((r) => r.origin.y));
  const right = Math.max(...rects.map((r) => r.origin.x + r.size.width));
  const bottom = Math.max(...rects.map((r) => r.origin.y + r.size.height));
  return { origin: { x: left, y: top }, size: { width: right - left, height: bottom - top } };
}

/**
 * Adds one text markup per target to the open document. A redaction is created pending: the
 * redact tool commits it, as for a selection. Returns how many were added.
 */
export function addTextMarkups(kind: TextMarkupKind, targets: TextMarkupTarget[]): number {
  if (!bound) return 0;
  const style = TEXT_MARKUP_STYLE[kind];
  const pad = kind === "redact" ? REDACT_PADDING : 0;
  let added = 0;
  for (const target of targets) {
    if (target.rects.length === 0) continue;
    const segmentRects = target.rects.map((r) => ({
      origin: { x: r.x - pad, y: r.y - pad },
      size: { width: r.width + pad * 2, height: r.height + pad * 2 },
    }));
    const annotation: Record<string, unknown> = {
      type: style.subtype,
      strokeColor: style.color,
      color: style.color,
      opacity: 1,
      rect: boundingRect(segmentRects),
      segmentRects,
      pageIndex: target.pageIndex,
      created: new Date(),
      id: uuidV4(),
    };
    if (kind === "highlight") annotation.blendMode = PdfBlendMode.Multiply;
    if (kind === "redact") {
      annotation.overlayColor = style.color;
      annotation.fillColor = style.color;
      annotation.interiorColor = style.color;
      annotation.backgroundColor = style.color;
    }
    try {
      bound.annotation.createAnnotation(target.pageIndex, annotation as never);
      added++;
    } catch {
      // The page is not available yet (document still loading); the hit is left unmarked.
    }
  }
  return added;
}

/**
 * Burns every pending redaction of the open document into its pages. Resolves false when nothing
 * is bound or the plugin could not commit; the text under a redaction is gone once this succeeds.
 */
export async function commitRedactions(): Promise<boolean> {
  const task = bound?.redaction?.commitAllPending();
  if (!task) return false;
  try {
    return (await task.toPromise()) !== false;
  } catch {
    return false;
  }
}

/**
 * Where every page of the open document sits in the viewer's scroll coordinates, in page order,
 * for keeping another view level with it. Null when no viewer is bound or its layout is not ready.
 */
export function getPageBoxes(): { index: number; top: number; height: number }[] | null {
  if (!bound?.scroll) return null;
  try {
    const items = bound.scroll.getLayout().virtualItems;
    if (items.length === 0) return null;
    return items.flatMap((item) =>
      item.pageLayouts.map((layout) => ({ index: layout.pageIndex, top: item.y + layout.y, height: layout.rotatedHeight })),
    );
  } catch {
    return null;
  }
}

/** Adds a finished annotation to the open document as one undo step; false when no page is ready for it. */
export function addAnnotation(pageIndex: number, annotation: PdfAnnotationObject): boolean {
  if (!bound) return false;
  try {
    bound.annotation.createAnnotation(pageIndex, annotation);
    return true;
  } catch {
    return false;
  }
}

/** Scrolls the open document so the centre of `rect` sits in the middle of the viewport. */
export function scrollToPageRect(pageIndex: number, rect: { x: number; y: number; width: number; height: number }): boolean {
  if (!bound?.scroll) return false;
  try {
    bound.scroll.scrollToPage({
      pageNumber: pageIndex + 1,
      pageCoordinates: { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 },
      alignX: 50,
      alignY: 50,
      behavior: "instant",
    });
    return true;
  } catch {
    return false;
  }
}

/** The markup with this id in the open document, whatever page it is on; undefined when it is gone. */
export function findMarkup(annotationId: string): PdfAnnotationObject | undefined {
  return listAnnotations().find((tracked) => tracked.object.id === annotationId)?.object;
}

/** The selected markups, in the plugin's order. */
export function getSelectedMarkups(): PdfAnnotationObject[] {
  const ids = new Set(selection);
  return listAnnotations()
    .filter((tracked) => ids.has(tracked.object.id))
    .map((tracked) => tracked.object);
}

/** Zero-based index of the page the viewer is scrolled to, or 0 when no viewer is bound. */
export function getCurrentPageIndex(): number {
  try {
    return Math.max(0, (bound?.scroll?.getCurrentPage() ?? 1) - 1);
  } catch {
    return 0;
  }
}

/** The bitmap the engine draws for a markup (an image stamp's picture), or null when it cannot be rendered. */
export function renderMarkupBitmap(annotation: PdfAnnotationObject, scaleFactor: number): Promise<Blob | null> {
  const api = bound?.annotation;
  if (!api) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      api.renderAnnotation({ pageIndex: annotation.pageIndex, annotation, options: { scaleFactor, dpr: 1 } }).wait(resolve, () => resolve(null));
    } catch {
      resolve(null);
    }
  });
}

/** What re-creating this markup needs beyond its object: for a stamp, its picture. Undefined for other markups. */
export async function exportMarkupContext(annotation: PdfAnnotationObject): Promise<AnnotationTransferItem["ctx"]> {
  if (annotation.type !== PdfAnnotationSubtype.STAMP) return undefined;
  const bitmap = await renderMarkupBitmap(annotation, STAMP_EXPORT_SCALE);
  if (!bitmap) return undefined;
  return { data: await bitmap.arrayBuffer(), mimeType: "image/png" };
}

/** Pixels per page point of a stamp picture taken for copying: sharp when pasted large, without ballooning small stamps. */
const STAMP_EXPORT_SCALE = 3;

/** Adds a markup built elsewhere, with the picture a stamp needs, as one undo step. */
export function createMarkup(pageIndex: number, annotation: PdfAnnotationObject | Record<string, unknown>, ctx?: AnnotationTransferItem["ctx"]): boolean {
  if (!bound) return false;
  try {
    bound.annotation.createAnnotation(pageIndex, annotation as PdfAnnotationObject, ctx as never);
    return true;
  } catch {
    return false;
  }
}
