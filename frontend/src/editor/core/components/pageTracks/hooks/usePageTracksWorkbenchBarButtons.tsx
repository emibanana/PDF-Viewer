import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import {
  useWorkbenchBarButtons,
  WorkbenchBarButtonWithAction,
} from "@editor/hooks/useWorkbenchBarButtons";
import { Icon } from "@editor/ui/Icon";
import {
  SelectByNumberPopover,
  SelectByNumberPopoverProps,
} from "@editor/components/pageTracks/SelectByNumberPopover";

export interface PageTracksBarParams {
  totalPages: number;
  selectedCount: number;
  canUndo: boolean;
  canRedo: boolean;
  wrap: boolean;
  onToggleWrap: () => void;
  canZoomIn: boolean;
  canZoomOut: boolean;
  onZoomIn: () => void;
  onZoomOut: () => void;
  /** Selects every page, or clears the selection when every page is selected. */
  onToggleSelectAll: () => void;
  /** Page-number selection across every track. */
  numberSelection: Pick<
    SelectByNumberPopoverProps,
    "pages" | "maxPages" | "selectedPageIds" | "onSelect"
  >;
  onRotate: (delta: number) => void;
  onDelete: () => void;
  onInsertBlankAfter: () => void;
  /** Picks a file and splices its pages in after the selection. */
  onInsertFile: () => void;
  /** Splices in the image on the clipboard after the selection. */
  onInsertFromClipboard: () => void;
  /** Picks a file whose pages replace the selected pages. */
  onReplaceFromFile: () => void;
  onDuplicate: () => void;
  onUndo: () => void;
  onRedo: () => void;
}

export function usePageTracksWorkbenchBarButtons(params: PageTracksBarParams) {
  const {
    totalPages,
    selectedCount,
    canUndo,
    canRedo,
    wrap,
    onToggleWrap,
    canZoomIn,
    canZoomOut,
    onZoomIn,
    onZoomOut,
    onToggleSelectAll,
    numberSelection,
    onRotate,
    onDelete,
    onInsertBlankAfter,
    onInsertFile,
    onInsertFromClipboard,
    onReplaceFromFile,
    onDuplicate,
    onUndo,
    onRedo,
  } = params;
  const { t } = useTranslation();

  const labels = {
    wrap: t("pageTracks.wrap.label", "Wrap pages"),
    zoomIn: t("pageTracks.zoomIn", "Zoom in"),
    zoomOut: t("pageTracks.zoomOut", "Zoom out"),
    selectAll: t("workbenchBar.selectAll", "Select All"),
    deselectAll: t("workbenchBar.deselectAll", "Deselect All"),
    selectByNumber: t("workbenchBar.selectByNumber", "Select by Page Numbers"),
    rotateLeft: t(
      "pageTracks.rotateSelectedLeft",
      "Rotate selected pages left",
    ),
    rotateRight: t(
      "pageTracks.rotateSelectedRight",
      "Rotate selected pages right",
    ),
    deleteSelected: t("pageTracks.deleteSelected", "Delete selected pages"),
    duplicate: t("pageTracks.duplicateSelected", "Duplicate selected pages"),
    insertBlankAfter: t(
      "pageTracks.insertBlankAfterSelected",
      "Insert blank pages after selected pages",
    ),
    insertFile: t("pageTracks.insertFromFile", "Insert pages from a file"),
    insertFromClipboard: t(
      "pageTracks.insertFromClipboard",
      "Insert image from clipboard",
    ),
    replaceFromFile: t(
      "pageTracks.replaceFromFile",
      "Replace selected pages with a file",
    ),
    undo: t("pageTracks.undo", "Undo"),
    redo: t("pageTracks.redo", "Redo"),
  };

  const hasPages = totalPages > 0;
  const hasSelection = selectedCount > 0;
  const allSelected = hasPages && selectedCount === totalPages;
  const selectAllLabel = allSelected ? labels.deselectAll : labels.selectAll;

  const buttons = useMemo<WorkbenchBarButtonWithAction[]>(
    () => [
      {
        id: "tracks-wrap",
        icon: <Icon name="text-wrap" size="1.25rem" />,
        tooltip: labels.wrap,
        ariaLabel: labels.wrap,
        section: "top" as const,
        order: 5,
        visible: hasPages,
        active: wrap,
        onClick: onToggleWrap,
      },
      {
        id: "tracks-zoom-out",
        icon: <Icon name="zoom-out" size="1.25rem" />,
        tooltip: labels.zoomOut,
        ariaLabel: labels.zoomOut,
        section: "top" as const,
        order: 6,
        disabled: !canZoomOut,
        visible: hasPages,
        onClick: onZoomOut,
      },
      {
        id: "tracks-zoom-in",
        icon: <Icon name="zoom-in" size="1.25rem" />,
        tooltip: labels.zoomIn,
        ariaLabel: labels.zoomIn,
        section: "top" as const,
        order: 7,
        disabled: !canZoomIn,
        visible: hasPages,
        onClick: onZoomIn,
      },
      {
        id: "tracks-select-all",
        icon: <Icon name="select-all" size="1.5rem" />,
        tooltip: selectAllLabel,
        ariaLabel: selectAllLabel,
        section: "top" as const,
        order: 10,
        visible: hasPages,
        active: allSelected,
        onClick: onToggleSelectAll,
      },
      {
        id: "tracks-select-by-number",
        tooltip: labels.selectByNumber,
        ariaLabel: labels.selectByNumber,
        section: "top" as const,
        order: 15,
        visible: hasPages,
        // The popover carries its own trigger, so the bar's click action and
        // tooltip wrapper are bypassed.
        render: () => (
          <SelectByNumberPopover
            label={labels.selectByNumber}
            iconSize="1.5rem"
            className="workbench-bar-action-icon"
            {...numberSelection}
          />
        ),
      },
      {
        id: "tracks-rotate-left",
        icon: <Icon name="rotate-ccw" size="1.25rem" />,
        tooltip: labels.rotateLeft,
        ariaLabel: labels.rotateLeft,
        section: "middle" as const,
        order: 10,
        disabled: !hasSelection,
        visible: hasPages,
        onClick: () => onRotate(-90),
      },
      {
        id: "tracks-rotate-right",
        icon: <Icon name="rotate-cw" size="1.25rem" />,
        tooltip: labels.rotateRight,
        ariaLabel: labels.rotateRight,
        section: "middle" as const,
        order: 20,
        disabled: !hasSelection,
        visible: hasPages,
        onClick: () => onRotate(90),
      },
      {
        id: "tracks-insert-blank-after",
        icon: <Icon name="file-plus" size="1.25rem" />,
        tooltip: labels.insertBlankAfter,
        ariaLabel: labels.insertBlankAfter,
        section: "middle" as const,
        order: 25,
        disabled: !hasSelection,
        visible: hasPages,
        onClick: onInsertBlankAfter,
      },
      {
        id: "tracks-insert-file",
        icon: <Icon name="file-up" size="1.25rem" />,
        tooltip: labels.insertFile,
        ariaLabel: labels.insertFile,
        section: "middle" as const,
        order: 26,
        visible: hasPages,
        onClick: onInsertFile,
      },
      {
        id: "tracks-insert-clipboard",
        icon: <Icon name="clipboard-plus" size="1.25rem" />,
        tooltip: labels.insertFromClipboard,
        ariaLabel: labels.insertFromClipboard,
        section: "middle" as const,
        order: 27,
        visible: hasPages,
        onClick: onInsertFromClipboard,
      },
      {
        id: "tracks-replace-from-file",
        icon: <Icon name="replace" size="1.25rem" />,
        tooltip: labels.replaceFromFile,
        ariaLabel: labels.replaceFromFile,
        section: "middle" as const,
        order: 27.5,
        disabled: !hasSelection,
        visible: hasPages,
        onClick: onReplaceFromFile,
      },
      {
        id: "tracks-duplicate-selected",
        icon: <Icon name="copy-plus" size="1.25rem" />,
        tooltip: labels.duplicate,
        ariaLabel: labels.duplicate,
        section: "middle" as const,
        order: 28,
        disabled: !hasSelection,
        visible: hasPages,
        onClick: onDuplicate,
      },
      {
        id: "tracks-delete-selected",
        icon: <Icon name="trash" size="1.5rem" />,
        tooltip: labels.deleteSelected,
        ariaLabel: labels.deleteSelected,
        section: "middle" as const,
        order: 30,
        disabled: !hasSelection,
        visible: hasPages,
        onClick: onDelete,
      },
      {
        id: "tracks-undo",
        icon: <Icon name="undo-2" size="1.25rem" />,
        tooltip: labels.undo,
        ariaLabel: labels.undo,
        section: "bottom" as const,
        order: 10,
        disabled: !canUndo,
        visible: hasPages,
        onClick: onUndo,
      },
      {
        id: "tracks-redo",
        icon: <Icon name="redo-2" size="1.25rem" />,
        tooltip: labels.redo,
        ariaLabel: labels.redo,
        section: "bottom" as const,
        order: 20,
        disabled: !canRedo,
        visible: hasPages,
        onClick: onRedo,
      },
    ],
    [
      labels.wrap,
      labels.zoomIn,
      labels.zoomOut,
      selectAllLabel,
      allSelected,
      labels.selectByNumber,
      labels.rotateLeft,
      labels.rotateRight,
      labels.deleteSelected,
      labels.duplicate,
      labels.insertBlankAfter,
      labels.insertFile,
      labels.insertFromClipboard,
      labels.replaceFromFile,
      labels.undo,
      labels.redo,
      hasPages,
      hasSelection,
      canUndo,
      canRedo,
      wrap,
      onToggleWrap,
      canZoomIn,
      canZoomOut,
      onZoomIn,
      onZoomOut,
      onToggleSelectAll,
      numberSelection,
      onRotate,
      onDelete,
      onInsertBlankAfter,
      onInsertFile,
      onInsertFromClipboard,
      onReplaceFromFile,
      onDuplicate,
      onUndo,
      onRedo,
    ],
  );

  useWorkbenchBarButtons(buttons);
}
