import { useSyncExternalStore } from "react";
import { getImageEdit, updateImageMarkup, type ImageCrop } from "@editor/services/markups/imageMarkup";

/** The image markup being cropped on the page. */
export interface ImageCropMode {
  /** Follows the markup across edits, which swap it for a new one. */
  annotationId: string;
  /** The crop when the mode began; Esc goes back to it. */
  entry: ImageCrop;
  /** The crop under the pointer mid-drag, until the markup carrying it exists. */
  draft: ImageCrop | null;
}

const SIDES = ["left", "top", "right", "bottom"] as const;

let state: ImageCropMode | null = null;
const listeners = new Set<() => void>();

function set(next: ImageCropMode | null): void {
  state = next;
  for (const listener of [...listeners]) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useImageCropMode(): ImageCropMode | null {
  return useSyncExternalStore(subscribe, () => state);
}

export function startImageCrop(annotationId: string): void {
  set({ annotationId, entry: getImageEdit(annotationId).crop, draft: null });
}

export function stopImageCrop(): void {
  if (state) set(null);
}

export function setImageCropDraft(draft: ImageCrop): void {
  if (state) set({ ...state, draft });
}

/** Keeps the mode on a markup an edit replaced; a no-op unless `oldId` is the one being cropped. */
export function followImageCrop(oldId: string, newId: string | null): void {
  if (state?.annotationId === oldId && newId) set({ ...state, annotationId: newId, draft: null });
}

/** Writes `crop` into the markup being cropped; the draft stays on screen until the new markup is in place. */
export async function commitImageCrop(crop: ImageCrop): Promise<void> {
  const mode = state;
  if (!mode) return;
  const id = await updateImageMarkup(mode.annotationId, { crop });
  if (id) followImageCrop(mode.annotationId, id);
  else if (state?.annotationId === mode.annotationId) set({ ...state, draft: null });
}

/** Leaves the mode with the crop it began with. */
export async function cancelImageCrop(): Promise<void> {
  const mode = state;
  if (!mode) return;
  const current = mode.draft ?? getImageEdit(mode.annotationId).crop;
  if (SIDES.some((side) => current[side] !== mode.entry[side])) await commitImageCrop(mode.entry);
  stopImageCrop();
}
