import { useSyncExternalStore } from "react";
import { armMeasureTool, listAnnotations, updateMarkup } from "@editor/services/markups/markupController";
import {
  markupKindOf,
  measureSpecForKind,
  mergeMarkupCustom,
  readMarkupCustom,
  relativeCutout,
  type MarkupAnnotation,
  type MarkupPoint,
} from "@editor/services/markups/markupModel";

/** The area or volume markup that the next shapes drawn on its page are cut out of. */
export interface CutoutTarget {
  pageIndex: number;
  id: string;
}

let target: CutoutTarget | null = null;
const listeners = new Set<() => void>();

function set(next: CutoutTarget | null): void {
  target = next;
  for (const listener of [...listeners]) listener();
}

export function getCutoutTarget(): CutoutTarget | null {
  return target;
}

export function useCutoutTarget(): CutoutTarget | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => target,
  );
}

function findMarkup(pageIndex: number, id: string): (MarkupAnnotation & { id: string }) | null {
  const tracked = listAnnotations().find((entry) => entry.object.id === id && entry.object.pageIndex === pageIndex);
  return tracked ? tracked.object : null;
}

/**
 * Starts adding cutouts to an area or volume: arms that markup's own tool, and every shape it
 * finishes on that page (click points or drag a rectangle) becomes a hole until
 * {@link stopCutouts} or Esc.
 */
export function startCutouts(pageIndex: number, id: string): void {
  const markup = findMarkup(pageIndex, id);
  const kind = markup ? markupKindOf(markup) : null;
  if (!markup || (kind !== "area" && kind !== "volume")) return;
  set({ pageIndex, id });
  armMeasureTool(measureSpecForKind(kind).id);
}

export function stopCutouts(): void {
  if (target) set(null);
}

/** The `custom` patch that adds `hole` (page coordinates) to the markup's cutouts. */
export function withCutout(markup: MarkupAnnotation, hole: readonly MarkupPoint[]): Record<string, unknown> {
  const existing = readMarkupCustom(markup.custom)?.cutouts ?? [];
  return mergeMarkupCustom(markup.custom, { cutouts: [...existing, relativeCutout(markup, hole)] });
}

/** The `custom` patch that removes every cutout. */
export function withoutCutouts(markup: MarkupAnnotation): Record<string, unknown> {
  return mergeMarkupCustom(markup.custom, { cutouts: undefined });
}

/**
 * Called by the area and volume tools as a shape is finished. True when it was taken as a
 * cutout (so it must not become a markup); false when no cutout is being added on that page.
 */
export function takeCutoutCommit(pageIndex: number, shape: object): boolean {
  if (!target || target.pageIndex !== pageIndex) return false;
  const markup = findMarkup(target.pageIndex, target.id);
  if (!markup) {
    set(null);
    return false;
  }
  const hole = (shape as { vertices?: MarkupPoint[] }).vertices;
  if (!hole || hole.length < 3) return true;
  updateMarkup(target.pageIndex, target.id, { custom: withCutout(markup, hole) });
  return true;
}
