import { useEffect, useRef, useState } from "react";
import { Menu, NumberInput, Paper } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { useViewer } from "@editor/contexts/ViewerContext";
import { ActionIcon } from "@editor/ui/ActionIcon";
import { Icon, type IconName } from "@editor/ui/Icon";
import { ZoomPercentInput } from "@editor/components/viewer/PdfViewerToolbar";
import { useResetZoom } from "@editor/components/viewer/useResetZoom";
import { getSplitPaneControls } from "@editor/services/splitView/splitPaneControls";
import {
  closeSplitView,
  resetSplitZoom,
  rotateSplit,
  setSplitDiff,
  setSplitFile,
  setSplitPercent,
  setSplitSync,
  useSplitView,
  zoomSplitIn,
  zoomSplitOut,
  type SplitPane,
} from "@editor/services/splitView/splitViewStore";
import { useMarkupDockLayout } from "@editor/components/viewer/markups/useMarkupDockLayout";
import { useSplitDocument } from "@editor/components/viewer/splitView/useSplitChoices";
import { DifferenceLegend } from "@editor/components/viewer/overlay/DifferenceLegend";
import "@editor/components/viewer/PdfViewerToolbar.css";
import "@editor/components/viewer/splitView/SplitViewPane.css";

const ICON_SIZE = 18;

interface PaneReadout {
  page: number;
  pageCount: number;
  percent: number;
}

/** The viewer's own page and zoom, kept current as it scrolls and zooms. */
function useMainReadout(): PaneReadout {
  const { activeFileId, getScrollState, getZoomState, registerImmediateScrollUpdate, registerImmediateZoomUpdate } =
    useViewer();
  const read = (): PaneReadout => ({
    page: getScrollState().currentPage,
    pageCount: getScrollState().totalPages,
    percent: getZoomState().zoomPercent || 100,
  });
  const [readout, setReadout] = useState(read);
  const readRef = useRef(read);
  readRef.current = read;

  useEffect(() => setReadout(readRef.current()), [activeFileId]);
  useEffect(
    () => registerImmediateScrollUpdate((page, pageCount) => setReadout((prev) => ({ ...prev, page, pageCount }))),
    [registerImmediateScrollUpdate],
  );
  useEffect(
    () => registerImmediateZoomUpdate((percent) => setReadout((prev) => ({ ...prev, percent }))),
    [registerImmediateZoomUpdate],
  );
  return readout;
}

/**
 * The one bar of the split view, centred across both panes. It carries what makes sense for a
 * pair of documents read side by side (paging, rotation, zoom, linked scrolling, which document
 * the second pane shows, and whether it marks what differs from the viewer's) and none of the viewer's editing or saving controls.
 *
 * Paging, rotation and zoom act on the pane the reader last pointed at; while the panes are
 * linked, rotation and zoom act on both and paging moves the pointed-at one, which the other follows.
 */
export function SplitViewBar() {
  const { t } = useTranslation();
  const split = useSplitView();
  const viewer = useViewer();
  const main = useMainReadout();
  const { choices, viewerFileId, shown } = useSplitDocument();
  const { bottomPx } = useMarkupDockLayout();
  const reset = useResetZoom();

  const active: SplitPane = split.activePane;
  const readout = active === "main" ? main : { page: split.page, pageCount: split.pageCount, percent: split.percent };
  const panes: SplitPane[] = split.sync ? ["main", "split"] : [active];
  const each = (action: Record<SplitPane, () => void>) => panes.forEach((pane) => action[pane]());

  const goToPage = (page: number) => {
    if (active === "main") viewer.scrollActions.scrollToPage(page);
    else getSplitPaneControls()?.goToPage(page);
  };
  const clampPage = (page: number) => Math.min(Math.max(page, 1), Math.max(readout.pageCount, 1));

  const [draft, setDraft] = useState<number | string>(readout.page);
  useEffect(() => setDraft(readout.page), [readout.page, active]);
  const commitPage = () => {
    const page = Number(draft);
    if (Number.isInteger(page) && page >= 1 && page <= readout.pageCount) goToPage(page);
    else setDraft(readout.page);
  };

  const iconButton = (icon: IconName, label: string, onClick: () => void, disabled = false) => (
    <ActionIcon variant="tertiary" size="sm" onClick={onClick} disabled={disabled} aria-label={label} title={label}>
      <Icon name={icon} size={ICON_SIZE} />
    </ActionIcon>
  );

  return (
    <div className="split-bar-dock" style={{ bottom: `calc(0.5rem + ${bottomPx}px)` }}>
      <Paper
        className="pdf-viewer-toolbar split-bar"
        data-testid="split-view-bar"
        px={10}
        py={6}
        onPointerDown={(event) => event.stopPropagation()}
      >
        {iconButton("chevron-first", t("viewer.firstPage", "First Page"), () => goToPage(1), readout.page <= 1)}
        {iconButton(
          "chevron-left",
          t("viewer.previousPage", "Previous Page"),
          () => goToPage(clampPage(readout.page - 1)),
          readout.page <= 1,
        )}
        <NumberInput
          aria-label={t("viewer.pageNumber", "Page number")}
          value={draft}
          onChange={setDraft}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) commitPage();
          }}
          onBlur={commitPage}
          min={1}
          max={readout.pageCount}
          allowDecimal={false}
          hideControls
          size="xs"
          styles={{ input: { width: "3rem", textAlign: "center", fontWeight: 500, fontSize: 13, padding: "0 4px" } }}
        />
        <span className="split-bar__total">/ {readout.pageCount}</span>
        {iconButton(
          "chevron-right",
          t("viewer.nextPage", "Next Page"),
          () => goToPage(clampPage(readout.page + 1)),
          readout.page >= readout.pageCount,
        )}
        {iconButton(
          "chevron-last",
          t("viewer.lastPage", "Last Page"),
          () => goToPage(readout.pageCount),
          readout.page >= readout.pageCount,
        )}

        <div className="pdf-viewer-toolbar__divider" />
        {iconButton("rotate-ccw", t("workbenchBar.rotateLeft", "Rotate Left"), () =>
          each({ main: () => viewer.rotationActions.rotateBackward(), split: () => rotateSplit(-90) }),
        )}
        {iconButton("rotate-cw", t("workbenchBar.rotateRight", "Rotate Right"), () =>
          each({ main: () => viewer.rotationActions.rotateForward(), split: () => rotateSplit(90) }),
        )}

        <div className="pdf-viewer-toolbar__divider" />
        {iconButton("zoom-out", t("viewer.zoomOut", "Zoom out"), () =>
          each({ main: () => viewer.zoomActions.zoomOut(), split: zoomSplitOut }),
        )}
        <ZoomPercentInput
          percent={readout.percent}
          label={t("viewer.zoomLevel", "Zoom level")}
          onCommit={(percent) =>
            each({ main: () => viewer.zoomActions.setZoomLevel?.(percent / 100), split: () => setSplitPercent(percent) })
          }
        />
        {iconButton("zoom-in", t("viewer.zoomIn", "Zoom in"), () =>
          each({ main: () => viewer.zoomActions.zoomIn(), split: zoomSplitIn }),
        )}
        {iconButton(reset.icon, reset.label, () =>
          each({ main: () => viewer.zoomActions.requestZoom(reset.level), split: resetSplitZoom }),
        )}

        <div className="pdf-viewer-toolbar__divider" />
        <ActionIcon
          variant="tertiary"
          accent={split.sync ? "brand" : "neutral"}
          size="sm"
          aria-pressed={split.sync}
          aria-label={t("splitView.sync", "Scroll both together")}
          title={t("splitView.sync", "Scroll both together")}
          onClick={() => setSplitSync(!split.sync)}
          data-testid="split-view-sync"
        >
          <Icon name="link" size={ICON_SIZE} />
        </ActionIcon>
        <ActionIcon
          variant="tertiary"
          accent={split.diff ? "brand" : "neutral"}
          size="sm"
          disabled={!shown}
          aria-pressed={split.diff}
          aria-label={t("overlay.showDifference", "Show difference")}
          title={t("overlay.showDifference", "Show difference")}
          onClick={() => setSplitDiff(!split.diff)}
          data-testid="split-view-difference"
        >
          <Icon name="image-compare" size={ICON_SIZE} />
        </ActionIcon>
        <DifferenceLegend
          mode="changes"
          nameA={choices.find((choice) => choice.id === viewerFileId)?.name ?? ""}
          nameB={shown?.name ?? ""}
        />
        <Menu shadow="md" position="top" withinPortal>
          <Menu.Target>
            <ActionIcon
              variant="tertiary"
              size="sm"
              aria-label={t("splitView.file", "Document in the second pane")}
              title={t("splitView.file", "Document in the second pane")}
              data-testid="split-view-file"
            >
              <Icon name="file-text" size={ICON_SIZE} />
            </ActionIcon>
          </Menu.Target>
          <Menu.Dropdown>
            {choices.map((choice) => (
              <Menu.Item
                key={choice.id}
                disabled={choice.id === viewerFileId}
                rightSection={choice.id === shown?.id ? <Icon name="check" size="0.9rem" /> : undefined}
                onClick={() => setSplitFile(choice.id)}
              >
                {choice.name}
              </Menu.Item>
            ))}
          </Menu.Dropdown>
        </Menu>
        {iconButton("x", t("splitView.close", "Close split view"), closeSplitView)}
      </Paper>
    </div>
  );
}
