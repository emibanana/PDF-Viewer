import type { AnnotationCapability } from "@embedpdf/plugin-annotation";
import { PdfAnnotationSubtype, type PdfAnnotationObject } from "@embedpdf/models";
import { suppressMenuSelection } from "@editor/components/viewer/annotationMenuSuppression";
import { cloudSizeWrite } from "@editor/services/markups/cloudModel";
import { computeMarkupPatch } from "@editor/services/markups/markupContents";
import { markupExtrasFor } from "@editor/services/markups/fileMarkupExtras";
import { fillOpacityOf } from "@editor/services/markups/fillOpacity";
import { placeForeignCaption } from "@editor/services/markups/foreignCaption";
import { labelAnchor } from "@editor/services/markups/labelPlacement";
import { textBoxCustomOf, textMarginOf, textTurnOf } from "@editor/services/markups/textBoxModel";
import { applyCurveVertexEdit, polylineBounds } from "@editor/services/markups/curveEditing";
import {
  isOwnMarkup,
  markupKindOf,
  mergeMarkupCustom,
  readMarkupCustom,
  type MarkupPoint,
} from "@editor/services/markups/markupModel";
import { DEFAULT_PRECISION, computeMeasurement, formatPrimary } from "@editor/services/markups/measureMath";
import { setMarkupsUi } from "@editor/services/markups/markupsUiStore";
import { pageTurnsOf } from "@editor/services/markups/pageTurns";
import {
  getActiveFileKey,
  getPageScale,
  getPageScales,
  subscribePageScales,
  type PageScale,
} from "@editor/services/markups/pageScaleStore";

/** Measurements from other programs whose geometry was edited here: their `/Contents` is ours from then on. */
const editedForeign = new Set<string>();

const GEOMETRY_KEYS = ["vertices", "linePoints"] as const;

function touchesGeometry(patch: object): boolean {
  return GEOMETRY_KEYS.some((key) => key in patch);
}

/**
 * What a saved appearance needs that the engine does not keep: how a text box's text is turned,
 * sized and coloured, a shape's separate fill opacity, and another program's measurement value.
 * Kept in `custom`, which the file
 * stores, so only markups edited here are redrawn on save. Null when `custom` already says so.
 */
function appearanceWrite(annotation: PdfAnnotationObject, turns: number): Partial<PdfAnnotationObject> | null {
  const custom = (annotation.custom ?? {}) as Record<string, unknown>;
  if (annotation.type === PdfAnnotationSubtype.FREETEXT) {
    // A box the engine rotated itself (drawn on a turned page) keeps the engine's appearance.
    if (annotation.rotation) return null;
    const next = {
      turn: textTurnOf(annotation),
      colour: annotation.fontColor,
      size: annotation.fontSize,
      margin: textMarginOf(annotation),
    };
    const current = textBoxCustomOf(annotation.custom);
    if (current && (Object.keys(next) as (keyof typeof next)[]).every((key) => current[key] === next[key])) return null;
    return { custom: { ...custom, textBox: next } };
  }
  const next: Record<string, unknown> = {};
  const fillOpacity = fillOpacityOf(annotation);
  if (fillOpacity !== null && custom.fillOpacity !== fillOpacity) next.fillOpacity = fillOpacity;
  const caption = markupExtrasFor(annotation.id)?.caption;
  const kind = caption && !isOwnMarkup(annotation) ? markupKindOf(annotation) : null;
  const anchor = kind ? labelAnchor(annotation, kind) : null;
  if (caption && anchor) {
    const runs = placeForeignCaption(annotation, caption, anchor, turns);
    if (JSON.stringify(custom.caption) !== JSON.stringify(runs)) next.caption = runs;
  }
  return Object.keys(next).length > 0 ? { custom: { ...custom, ...next } } : null;
}

function measuredText(annotation: PdfAnnotationObject, pageScale: PageScale | null): string | null {
  const measurement = computeMeasurement(annotation, pageScale?.scale ?? null);
  return measurement ? formatPrimary(measurement, pageScale?.precision ?? DEFAULT_PRECISION) : null;
}

/**
 * The fields that keep a curve's clicked points and sampled spline in step with a vertex edit:
 * a dragged control-point handle re-samples the spline, a moved curve moves its points, and an
 * edit that fits neither drops the points. Derived from the pre-edit object, which is consistent,
 * so an undo restores them too. Null when `before` is not a curve or the patch has no vertices.
 */
function curveEditWrite(
  before: PdfAnnotationObject,
  patch: Partial<PdfAnnotationObject>,
  current: PdfAnnotationObject,
): Partial<PdfAnnotationObject> | null {
  const beforeCustom = readMarkupCustom(before.custom);
  const controlPoints = beforeCustom?.controlPoints;
  const patched = (patch as { vertices?: MarkupPoint[] }).vertices;
  const beforeVertices = (before as { vertices?: MarkupPoint[] }).vertices;
  if (!controlPoints || !patched || !beforeVertices) return null;
  const edit = applyCurveVertexEdit(controlPoints, beforeVertices, patched, beforeCustom?.kind);
  const custom = mergeMarkupCustom(current.custom, { controlPoints: edit?.controlPoints });
  if (!edit) return { custom };
  const resampled = edit.vertices.length !== patched.length || edit.vertices.some((p, i) => p !== patched[i]);
  if (!resampled) return { custom };
  const strokeWidth = (current as { strokeWidth?: number }).strokeWidth ?? 1;
  return { custom, vertices: edit.vertices, rect: polylineBounds(edit.vertices, strokeWidth) };
}

/**
 * Keeps `/Contents` and the default wall height or slab depth of our measurement markups right
 * after every change, including undo and redo. Events are handled before the plugin commits
 * them, so the fix is written into the annotation object with `syncAnnotationObject`: no second
 * undo step, and the commit that follows carries it.
 *
 * The annotation is read from the plugin's state, not rebuilt from the event: an undo event
 * carries only the keys the original edit patched, so the pre-edit object plus that patch has
 * the old `/Contents` while the state still holds the edited one.
 *
 * A measurement another program wrote keeps its own `/Contents` until its geometry is edited
 * here and the measured value changes; from then on it is kept in step like ours.
 *
 * A page whose scale the user changes is different: nothing about the annotation changed, so its
 * markups are patched through `updateAnnotations` and the document is marked as changed. The
 * selection stays where it was (see `suppressMenuSelection`).
 * Scales read from the file never rewrite anything.
 */
export function attachMarkupSync(api: AnnotationCapability): () => void {
  const stopEvents = api.onAnnotationEvent((event) => {
    if (event.type === "loaded") {
      for (const { object } of api.forDocument(event.documentId).getAnnotations()) {
        const size = cloudSizeWrite(object as Parameters<typeof cloudSizeWrite>[0]);
        if (size) api.syncAnnotationObject(object.id, size, event.documentId);
      }
    }
    if (event.type !== "create" && event.type !== "update") return;
    if (event.committed) return;
    const merged =
      event.type === "update" ? ({ ...event.annotation, ...event.patch } as PdfAnnotationObject) : event.annotation;
    let annotation =
      event.type === "update"
        ? (api.forDocument(event.documentId).getAnnotationById(event.annotation.id)?.object ?? merged)
        : merged;
    const pageScale = getPageScale(getActiveFileKey(), event.pageIndex);
    const curveWrite = event.type === "update" ? curveEditWrite(event.annotation, event.patch, annotation) : null;
    if (curveWrite) annotation = { ...annotation, ...curveWrite } as PdfAnnotationObject;
    const foreignKey = `${event.documentId}:${annotation.id}`;
    if (
      event.type === "update" &&
      !isOwnMarkup(annotation) &&
      markupKindOf(annotation) &&
      touchesGeometry(event.patch) &&
      measuredText(event.annotation, pageScale) !== measuredText(annotation, pageScale)
    ) {
      editedForeign.add(foreignKey);
    }
    const patch = computeMarkupPatch(annotation, pageScale, {
      rewriteForeignContents: editedForeign.has(foreignKey),
      turns: pageTurnsOf(event.pageIndex),
    });
    let write: Partial<PdfAnnotationObject> | null = curveWrite ? { ...curveWrite, ...patch } : patch;
    const saved = appearanceWrite({ ...annotation, ...write } as PdfAnnotationObject, pageTurnsOf(event.pageIndex));
    if (saved) write = { ...write, ...saved };
    // The plugin stamps the local user as author on every update; the author is whoever made the
    // markup, as in Revu, so an edit must not rewrite a reviewer's name.
    const originalAuthor = event.type === "update" ? event.annotation.author : undefined;
    if (originalAuthor && annotation.author !== originalAuthor) write = { ...write, author: originalAuthor };
    if (write) api.syncAnnotationObject(annotation.id, write, event.documentId);
  });

  let seenKey = getActiveFileKey();
  let seen = new Map<number, PageScale>(seenKey ? getPageScales(seenKey) : []);
  const stopScales = subscribePageScales(() => {
    const key = getActiveFileKey();
    const current = key ? getPageScales(key) : new Map<number, PageScale>();
    const changedPages: number[] = [];
    if (key === seenKey) {
      for (const [pageIndex, entry] of current) {
        if (seen.get(pageIndex) !== entry && entry.source === "user") changedPages.push(pageIndex);
      }
      for (const pageIndex of seen.keys()) if (!current.has(pageIndex)) changedPages.push(pageIndex);
    }
    seenKey = key;
    seen = new Map(current);
    const patches = changedPages.flatMap((pageIndex) =>
      api.getAnnotations({ pageIndex }).flatMap((tracked) => {
        if (tracked.commitState === "deleted") return [];
        const patch = computeMarkupPatch(tracked.object, current.get(pageIndex) ?? null, { turns: pageTurnsOf(pageIndex) });
        return patch ? [{ pageIndex, id: tracked.object.id, patch: patch as Partial<PdfAnnotationObject> }] : [];
      }),
    );
    if (patches.length > 0) {
      // The user changed a page setting, not these markups: the viewer must not select one.
      suppressMenuSelection(patches.map((entry) => entry.id));
      api.updateAnnotations(patches);
    }
  });

  return () => {
    stopEvents?.();
    stopScales();
  };
}

/** Mirrors the plugin's selection and armed tool into the markups UI store. */
export function attachMarkupUiSync(api: AnnotationCapability): () => void {
  const stopState = api.onStateChange(({ state }) => {
    const selectedId = state.selectedUid ?? null;
    const pageIndex = selectedId ? (state.byUid[selectedId]?.object.pageIndex ?? null) : null;
    setMarkupsUi({ selectedAnnotationId: selectedId, selectedPageIndex: pageIndex });
  });
  const stopTool = api.onActiveToolChange(({ tool }) => setMarkupsUi({ armedToolId: tool?.id ?? null }));
  return () => {
    stopState?.();
    stopTool?.();
  };
}
