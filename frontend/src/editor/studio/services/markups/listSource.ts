import {
  deleteMarkups,
  listAnnotations,
  selectMarkup,
  setMarkupSelection,
  toggleMarkupSelection,
  updateMarkups,
} from "@editor/services/markups/markupController";
import { withMarkupField, withMarkupStatus, type MarkupRow } from "@editor/services/markups/markupRows";
import { showReaderNavTab } from "@editor/utils/readerNavStore";

/**
 * Everything the Markups List shows. It is plain data so the list can render in this window or in
 * a pop-out window that receives it as messages.
 */
export interface ListSnapshot {
  rows: MarkupRow[];
  selection: string[];
  focusedId: string | null;
  fileName: string | null;
  /** Where the file lives on disk; null for a file that was never saved or opened from there. */
  filePath: string | null;
}

export const EMPTY_SNAPSHOT: ListSnapshot = { rows: [], selection: [], focusedId: null, fileName: null, filePath: null };

/** What the list can ask of the document it shows; each one runs where the document is open. */
export type ListCommand =
  | { type: "select"; pageIndex: number; id: string }
  | { type: "toggle"; pageIndex: number; id: string }
  | { type: "setSelection"; ids: string[] }
  | { type: "delete"; targets: { pageIndex: number; id: string }[] }
  | { type: "status"; ids: string[]; status: string }
  | { type: "hidden"; ids: string[]; hidden: boolean }
  | { type: "field"; ids: string[]; columnId: string; value: string }
  | { type: "showProperties" };

export interface MarkupsListSource {
  snapshot: ListSnapshot;
  send: (command: ListCommand) => void;
}

/** Applies a list command to the document open in this window's viewer. */
export function runListCommand(command: ListCommand): void {
  switch (command.type) {
    case "select":
      selectMarkup(command.pageIndex, command.id, { scroll: true });
      return;
    case "toggle":
      toggleMarkupSelection(command.pageIndex, command.id);
      return;
    case "setSelection":
      setMarkupSelection(command.ids);
      return;
    case "delete":
      deleteMarkups(command.targets);
      return;
    case "status":
      patchAnnotations(command.ids, (annotation) => ({ custom: withMarkupStatus(annotation.custom, command.status) }));
      return;
    case "hidden":
      patchAnnotations(command.ids, (annotation) => {
        const flags = ((annotation.flags as string[] | undefined) ?? []).filter(
          (flag) => flag !== "hidden" && flag !== "noView",
        );
        return { flags: command.hidden ? [...flags, "hidden"] : flags };
      });
      return;
    case "field":
      patchAnnotations(command.ids, (annotation) => ({
        custom: withMarkupField(annotation.custom, command.columnId, command.value),
      }));
      return;
    case "showProperties":
      showReaderNavTab("measure");
  }
}

function patchAnnotations(ids: readonly string[], patchFor: (annotation: Record<string, unknown>) => Record<string, unknown>) {
  const wanted = new Set(ids);
  updateMarkups(
    listAnnotations().flatMap((tracked) => {
      const annotation = tracked.object as unknown as Record<string, unknown>;
      return wanted.has(tracked.object.id) ? [{ pageIndex: tracked.object.pageIndex, id: tracked.object.id, patch: patchFor(annotation) }] : [];
    }),
  );
}
