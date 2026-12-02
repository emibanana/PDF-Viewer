import { useState, type DragEvent } from "react";
import { useTranslation } from "react-i18next";
import { useFileHandler } from "@editor/hooks/useFileHandler";
import { useDropzoneFiles } from "@editor/hooks/useDropzoneFiles";
import { holdViewerJump } from "@editor/services/viewerJumpHold";
import { beginDroppedPathLookup } from "@editor/services/droppedFilePaths";
import { isPdfFile } from "@editor/utils/fileUtils";
import { alert } from "@editor/components/toast";
import type { SplitChoice } from "@editor/components/viewer/splitView/useSplitChoices";

const isFileDrag = (event: DragEvent<HTMLElement>) => event.dataTransfer.types.includes("Files");

export interface PaneFileDrop {
  /** A file is being dragged over the pane. */
  dropTarget: boolean;
  handlers: {
    onDragEnter: (event: DragEvent<HTMLElement>) => void;
    onDragOver: (event: DragEvent<HTMLElement>) => void;
    onDragLeave: (event: DragEvent<HTMLElement>) => void;
    onDrop: (event: DragEvent<HTMLElement>) => Promise<void>;
  };
}

/**
 * Makes a pane beside the viewer take dropped files: they are added to the workbench without
 * moving the viewer, and `onOpened` gets the id of the first PDF among them. The workbench takes
 * a drop anywhere and opens the file in the viewer, so these handlers keep the events to themselves.
 * `choices` are the open PDFs, where a dropped file that is already open is found.
 */
export function usePaneFileDrop(choices: SplitChoice[], onOpened: (fileId: string) => void): PaneFileDrop {
  const { t } = useTranslation();
  const { addFiles } = useFileHandler();
  const getDropzoneFiles = useDropzoneFiles();
  const [dropTarget, setDropTarget] = useState(false);

  const reportFailure = (cause: unknown, count: number) =>
    alert({
      alertType: "error",
      title:
        count === 1
          ? t("workbench.dropFailedSingle", "Your file couldn't be added")
          : t("workbench.dropFailedSome", "{{failed}} of your files couldn't be added", { failed: count }),
      body: cause instanceof Error ? cause.message : undefined,
      expandable: false,
      durationMs: 5000,
    });

  const onDragOver = (event: DragEvent<HTMLElement>) => {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "copy";
    setDropTarget(true);
  };
  const onDragLeave = (event: DragEvent<HTMLElement>) => {
    if (!isFileDrag(event)) return;
    event.stopPropagation();
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropTarget(false);
  };
  const onDrop = async (event: DragEvent<HTMLElement>) => {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    event.stopPropagation();
    setDropTarget(false);
    const pathLookup = beginDroppedPathLookup(event.dataTransfer);
    const files = (await getDropzoneFiles(event)).filter((item): item is File => item instanceof File);
    if (files.length === 0) return;
    pathLookup.link(files);
    const releaseViewer = holdViewerJump();
    try {
      const added = await addFiles(files, { selectFiles: false });
      const pdfs = files.filter(isPdfFile);
      const opened = added.find((file) => isPdfFile(file));
      // A file already open is not added again, so it is found among the open ones.
      const existing = pdfs.length
        ? choices.find((choice) => choice.name === pdfs[0].name && choice.file.size === pdfs[0].size)
        : undefined;
      const id = opened?.fileId ?? existing?.id;
      if (id) onOpened(id);
    } catch (cause) {
      reportFailure(cause, files.length);
    } finally {
      releaseViewer();
    }
  };

  return { dropTarget, handlers: { onDragEnter: onDragOver, onDragOver, onDragLeave, onDrop } };
}
