import { useSyncExternalStore } from "react";
import { PdfAnnotationSubtype } from "@embedpdf/models";
import type { AnnotationCapability } from "@embedpdf/plugin-annotation";
import { CLOUD_PLUS_TOOL_ID } from "@editor/services/markups/cloudModel";

/**
 * Which text box is being typed in. The annotation plugin's own editing state only ends on a click
 * on the bare page, so the viewer keeps its own and ends it on any click outside the box.
 */
let editingId: string | null = null;
const listeners = new Set<() => void>();

function set(next: string | null): void {
  if (editingId === next) return;
  editingId = next;
  for (const listener of listeners) listener();
}

export const startTextEdit = (id: string) => set(id);

export function endTextEdit(id: string): void {
  if (editingId === id) set(null);
}

/**
 * Starts typing in a text box as soon as a tool has drawn it. Those tools leave the plugin's
 * `editAfterCreate` off, so this is their only way into editing.
 */
export function editNewTextBoxes(annotation: AnnotationCapability): () => void {
  return annotation.onAnnotationEvent((event) => {
    if (event.type !== "create" || event.committed || event.annotation.type !== PdfAnnotationSubtype.FREETEXT) return;
    const tool = annotation.getActiveTool();
    if (tool?.defaults.type === PdfAnnotationSubtype.FREETEXT || tool?.id === CLOUD_PLUS_TOOL_ID) startTextEdit(event.annotation.id);
  });
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const useIsTextEditing = (id: string) => useSyncExternalStore(subscribe, () => editingId === id);
