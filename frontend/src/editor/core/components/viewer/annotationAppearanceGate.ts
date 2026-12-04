import { PdfAnnotationSubtype, PdfErrorCode, Task } from "@embedpdf/models";
import type { PdfAnnotationObject, PdfErrorReason } from "@embedpdf/models";
import type {
  AnnotationCapability,
  AnnotationTool,
} from "@embedpdf/plugin-annotation";

/**
 * Stops the annotation plugin from rasterising appearance streams it will not draw, and from
 * rasterising them at every frame of a zoom.
 *
 * The plugin's per-page layer asks for `getPageAppearances` whenever the scale changes. That
 * renders every annotation on the page that has an appearance stream to a bitmap at
 * scale x dpr, whether or not any renderer uses it, and never cancels the previous request. On a
 * takeoff sheet with a few hundred markups one request at 400% is about 90 Mpx; a zoom glide
 * queues one per frame per visible page, and the page tiles wait behind them on the one PDFium
 * worker.
 *
 * - A page whose annotations all draw as vectors gets an empty map and costs nothing.
 * - Otherwise a scale change is answered once the scale has held for `settleMs`. A superseded
 *   request never settles, so the layer keeps the bitmaps it has, stretched, until then.
 *
 * Must stay in step with how the plugin picks the bitmap (`useAP` in its `Annotations` layer):
 * the matched tool's `behavior.useAppearanceStream`, then the renderer's flag, then true.
 */

export const APPEARANCE_SETTLE_MS = 200;

/** Subtypes whose renderer in this viewer draws without the appearance stream. */
const VECTOR_RENDERER_SUBTYPES: ReadonlySet<PdfAnnotationSubtype> = new Set([
  PdfAnnotationSubtype.LINK,
  PdfAnnotationSubtype.STAMP,
]);

type AppearanceOptions = { scaleFactor?: number; dpr?: number } | undefined;
type AppearanceTask = Task<Record<string, unknown>, PdfErrorReason>;
type GetPageAppearances = (
  pageIndex: number,
  options?: AppearanceOptions,
  documentId?: string,
) => AppearanceTask;

/** The plugin instance: `getPageAppearances` is what its capability and page layer call. */
export interface AppearanceHost {
  getPageAppearances: GetPageAppearances;
}

export type AppearanceLookup = Pick<
  AnnotationCapability,
  "forDocument" | "findToolForAnnotation"
> &
  Partial<Pick<AnnotationCapability, "getTools">>;

export function annotationNeedsAppearance(
  annotation: PdfAnnotationObject,
  tool: AnnotationTool | null,
): boolean {
  const toolFlag = tool?.behavior?.useAppearanceStream;
  if (toolFlag !== undefined) return toolFlag;
  return !VECTOR_RENDERER_SUBTYPES.has(annotation.type);
}

/**
 * False only when the page's annotations are known and every one of them draws as a vector.
 * A page the plugin has not loaded yet counts as needing appearances, as the engine would.
 */
export function pageNeedsAppearances(
  lookup: AppearanceLookup,
  documentId: string,
  pageIndex: number,
): boolean {
  const state = lookup.forDocument(documentId).getState();
  const uids = state.pages[pageIndex];
  if (!uids) return true;
  return uids.some((uid) => {
    const annotation = state.byUid[uid]?.object;
    return (
      !!annotation &&
      annotationNeedsAppearance(
        annotation,
        lookup.findToolForAnnotation(annotation),
      )
    );
  });
}

interface NeedsEntry {
  uids: readonly string[] | undefined;
  byUid: object;
  tools: unknown;
  value: boolean;
}

interface PageEntry {
  renderedScale: number | null;
  timer: ReturnType<typeof setTimeout> | null;
  inFlight: AppearanceTask | null;
}

function scaleKey(options: AppearanceOptions): number {
  return (options?.scaleFactor ?? 1) * (options?.dpr ?? 1);
}

function resolved(): AppearanceTask {
  const task: AppearanceTask = new Task();
  task.resolve({});
  return task;
}

const SUPERSEDED: PdfErrorReason = {
  code: PdfErrorCode.Cancelled,
  message: "superseded by a later zoom",
};

/**
 * Replaces `host.getPageAppearances` with the gated version. Returns the function that puts the
 * original back.
 */
export function installAppearanceGate(
  host: AppearanceHost,
  lookup: AppearanceLookup,
  settleMs: number = APPEARANCE_SETTLE_MS,
): () => void {
  const ownBefore = Object.prototype.hasOwnProperty.call(
    host,
    "getPageAppearances",
  );
  const previous = host.getPageAppearances;
  const original: GetPageAppearances = previous.bind(host);
  const pages = new Map<string, PageEntry>();
  const needs = new Map<string, NeedsEntry>();

  // The layer asks at every zoom frame; rescanning a few hundred annotations' tools each time
  // showed up in the frame budget, and the answer only changes with the annotations or the tools.
  const needsAppearances = (documentId: string, pageIndex: number) => {
    const state = lookup.forDocument(documentId).getState();
    const uids = state.pages[pageIndex];
    const tools = lookup.getTools?.();
    const key = `${documentId}:${pageIndex}`;
    const hit = needs.get(key);
    if (
      hit &&
      hit.uids === uids &&
      hit.byUid === state.byUid &&
      hit.tools === tools
    )
      return hit.value;
    const value = pageNeedsAppearances(lookup, documentId, pageIndex);
    needs.set(key, { uids, byUid: state.byUid, tools, value });
    return value;
  };

  const run = (
    entry: PageEntry,
    out: AppearanceTask,
    pageIndex: number,
    options: AppearanceOptions,
    documentId: string,
  ) => {
    const task = original(pageIndex, options, documentId);
    entry.inFlight = task;
    task.wait(
      (map) => {
        if (entry.inFlight !== task) return;
        entry.inFlight = null;
        entry.renderedScale = scaleKey(options);
        out.resolve(map);
      },
      (error) => {
        if (entry.inFlight !== task) return;
        entry.inFlight = null;
        out.fail(error);
      },
    );
  };

  const gated: GetPageAppearances = (pageIndex, options, documentId) => {
    if (!documentId || !needsAppearances(documentId, pageIndex)) {
      return documentId ? resolved() : original(pageIndex, options, documentId);
    }
    const key = `${documentId}:${pageIndex}`;
    let entry = pages.get(key);
    if (!entry) {
      entry = { renderedScale: null, timer: null, inFlight: null };
      pages.set(key, entry);
    }
    if (entry.timer) clearTimeout(entry.timer);
    entry.timer = null;
    entry.inFlight?.abort(SUPERSEDED);
    entry.inFlight = null;

    const out: AppearanceTask = new Task();
    const current = entry;
    const firstOrSameScale =
      current.renderedScale === null ||
      current.renderedScale === scaleKey(options);
    if (firstOrSameScale) {
      run(current, out, pageIndex, options, documentId);
    } else {
      current.timer = setTimeout(() => {
        current.timer = null;
        run(current, out, pageIndex, options, documentId);
      }, settleMs);
    }
    return out;
  };

  host.getPageAppearances = gated;
  return () => {
    for (const entry of pages.values()) {
      if (entry.timer) clearTimeout(entry.timer);
      entry.inFlight?.abort(SUPERSEDED);
    }
    pages.clear();
    if (host.getPageAppearances !== gated) return;
    if (ownBefore) host.getPageAppearances = previous;
    else delete (host as Partial<AppearanceHost>).getPageAppearances;
  };
}
