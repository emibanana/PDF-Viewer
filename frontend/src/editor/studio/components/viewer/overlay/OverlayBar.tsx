import { useEffect, useState } from "react";
import { Menu, NumberInput, Paper, Popover, Slider } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { useViewer } from "@editor/contexts/ViewerContext";
import { ActionIcon } from "@editor/ui/ActionIcon";
import { Icon, type IconName } from "@editor/ui/Icon";
import { SegmentedControl } from "@editor/ui/SegmentedControl";
import { ZoomPercentInput } from "@editor/components/viewer/PdfViewerToolbar";
import {
  OVERLAY_COLOURS,
  closeOverlay,
  nudgeOverlay,
  resetOverlayNudge,
  resetOverlayZoom,
  setOverlayBalance,
  setOverlayColours,
  setOverlayFile,
  setOverlayMode,
  setOverlayOtherPage,
  setOverlayPercent,
  swapOverlayRoles,
  useOverlay,
  zoomOverlayIn,
  zoomOverlayOut,
  type OverlayMode,
} from "@editor/services/overlay/overlayStore";
import { useMarkupDockLayout } from "@editor/components/viewer/markups/useMarkupDockLayout";
import { useViewerPage } from "@editor/components/viewer/markups/useViewerPage";
import { useOverlayDocuments } from "@editor/components/viewer/overlay/useOverlayDocuments";
import "@editor/components/viewer/PdfViewerToolbar.css";
import "@editor/components/viewer/splitView/SplitViewPane.css";
import "@editor/components/viewer/overlay/OverlayPane.css";

const ICON_SIZE = 18;
const NUDGE_MM = 0.5;
const NUDGE_COARSE_MM = 5;

const INPUT_STYLES = { input: { width: "3rem", textAlign: "center" as const, fontWeight: 500, fontSize: 13, padding: "0 4px" } };

/** A page number field that commits on Enter or blur and falls back to `page` when out of range. */
function PageField({
  page,
  pageCount,
  label,
  onCommit,
}: {
  page: number;
  pageCount: number;
  label: string;
  onCommit: (page: number) => void;
}) {
  const [draft, setDraft] = useState<number | string>(page);
  useEffect(() => setDraft(page), [page]);
  const commit = () => {
    const value = Number(draft);
    if (Number.isInteger(value) && value >= 1 && value <= pageCount) onCommit(value);
    else setDraft(page);
  };
  return (
    <>
      <NumberInput
        aria-label={label}
        value={draft}
        onChange={setDraft}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.nativeEvent.isComposing) commit();
        }}
        onBlur={commit}
        min={1}
        max={pageCount}
        allowDecimal={false}
        hideControls
        size="xs"
        styles={INPUT_STYLES}
      />
      <span className="split-bar__total">/ {pageCount}</span>
    </>
  );
}

function ColourRow({ label, value, onPick }: { label: string; value: string; onPick: (colour: string) => void }) {
  return (
    <div>
      <div className="overlay-colour-label">{label}</div>
      <div className="overlay-swatches" role="group" aria-label={label}>
        {OVERLAY_COLOURS.map((colour) => (
          <button
            key={colour}
            type="button"
            className="overlay-swatch"
            style={{ background: colour }}
            aria-label={colour}
            aria-pressed={colour === value}
            onClick={() => onPick(colour)}
          />
        ))}
      </div>
    </div>
  );
}

/**
 * The overlay compare's bar, centred across the viewer and the overlay pane. Paging moves the
 * viewer, which the overlay follows; the second document's page is chosen beside it and kept
 * that many pages apart as the viewer pages on.
 */
export function OverlayBar() {
  const { t } = useTranslation();
  const overlay = useOverlay();
  const viewer = useViewer();
  const { pageIndex, totalPages } = useViewerPage();
  const { choices, current, other } = useOverlayDocuments();
  const { bottomPx } = useMarkupDockLayout();

  const viewerPage = pageIndex + 1;
  const otherCount = overlay.otherPageCount;
  const otherPage = Math.min(Math.max(viewerPage + overlay.pageShift, 1), Math.max(otherCount, 1));
  const goToViewerPage = (page: number) => viewer.scrollActions.scrollToPage(Math.min(Math.max(page, 1), totalPages));
  const goToOtherPage = (page: number) =>
    setOverlayOtherPage(viewerPage, Math.min(Math.max(page, 1), Math.max(otherCount, 1)));

  const iconButton = (icon: IconName, label: string, onClick: () => void, disabled = false, testId?: string) => (
    <ActionIcon
      variant="tertiary"
      size="sm"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      data-testid={testId}
    >
      <Icon name={icon} size={ICON_SIZE} />
    </ActionIcon>
  );
  const nudgeButton = (icon: IconName, label: string, dx: number, dy: number) => (
    <ActionIcon
      variant="tertiary"
      size="sm"
      aria-label={label}
      title={label}
      onClick={(event) => {
        const step = event.shiftKey ? NUDGE_COARSE_MM : NUDGE_MM;
        nudgeOverlay(dx * step, dy * step);
      }}
    >
      <Icon name={icon} size={ICON_SIZE} />
    </ActionIcon>
  );

  const modes: { value: OverlayMode; label: string }[] = [
    { value: "perFile", label: t("overlay.modePerFile", "Colour per file") },
    { value: "changes", label: t("overlay.modeChanges", "Changes only") },
  ];
  const nudged = overlay.offsetXmm !== 0 || overlay.offsetYmm !== 0;

  return (
    <div className="split-bar-dock" style={{ bottom: `calc(0.5rem + ${bottomPx}px)` }}>
      <Paper
        className="pdf-viewer-toolbar split-bar"
        data-testid="overlay-bar"
        px={10}
        py={6}
        onPointerDown={(event) => event.stopPropagation()}
      >
        {iconButton(
          "chevron-left",
          t("viewer.previousPage", "Previous Page"),
          () => goToViewerPage(viewerPage - 1),
          viewerPage <= 1,
        )}
        <PageField
          page={viewerPage}
          pageCount={totalPages}
          label={t("viewer.pageNumber", "Page number")}
          onCommit={goToViewerPage}
        />
        {iconButton(
          "chevron-right",
          t("viewer.nextPage", "Next Page"),
          () => goToViewerPage(viewerPage + 1),
          viewerPage >= totalPages,
        )}

        <div className="pdf-viewer-toolbar__divider" />
        <span className="split-bar__total">{t("overlay.against", "over")}</span>
        {iconButton(
          "chevron-left",
          t("overlay.otherPrevious", "Previous page of the second document"),
          () => goToOtherPage(otherPage - 1),
          !other || otherPage <= 1,
          "overlay-other-previous",
        )}
        <PageField
          page={otherPage}
          pageCount={otherCount}
          label={t("overlay.otherPage", "Page of the second document")}
          onCommit={goToOtherPage}
        />
        {iconButton(
          "chevron-right",
          t("overlay.otherNext", "Next page of the second document"),
          () => goToOtherPage(otherPage + 1),
          !other || otherPage >= otherCount,
          "overlay-other-next",
        )}

        <div className="pdf-viewer-toolbar__divider" />
        <SegmentedControl options={modes} value={overlay.mode} onChange={setOverlayMode} size="xs" />
        <Popover position="top" shadow="md" withinPortal>
          <Popover.Target>
            <ActionIcon
              variant="tertiary"
              size="sm"
              disabled={overlay.mode !== "perFile"}
              aria-label={t("overlay.colours", "Colours")}
              title={t("overlay.colours", "Colours")}
              data-testid="overlay-colours"
            >
              <Icon name="palette" size={ICON_SIZE} />
            </ActionIcon>
          </Popover.Target>
          <Popover.Dropdown>
            <ColourRow
              label={t("overlay.oldColour", "Old document")}
              value={overlay.oldColour}
              onPick={(oldColour) => setOverlayColours({ oldColour })}
            />
            <ColourRow
              label={t("overlay.newColour", "New document")}
              value={overlay.newColour}
              onPick={(newColour) => setOverlayColours({ newColour })}
            />
          </Popover.Dropdown>
        </Popover>
        {iconButton(
          "flip-horizontal-2",
          t("overlay.swap", "Swap old and new"),
          swapOverlayRoles,
          false,
          "overlay-swap",
        )}
        <Slider
          aria-label={t("overlay.balance", "Fade between old and new")}
          title={t("overlay.balance", "Fade between old and new")}
          value={overlay.balance}
          onChange={setOverlayBalance}
          onDoubleClick={() => setOverlayBalance(0.5)}
          min={0}
          max={1}
          step={0.05}
          size="sm"
          w={90}
          label={null}
          marks={[{ value: 0.5 }]}
        />
        <Popover position="top" shadow="md" withinPortal>
          <Popover.Target>
            <ActionIcon
              variant="tertiary"
              size="sm"
              accent={nudged ? "brand" : "neutral"}
              aria-label={t("overlay.nudge", "Align the second document")}
              title={t("overlay.nudge", "Align the second document")}
              data-testid="overlay-nudge"
            >
              <Icon name="move" size={ICON_SIZE} />
            </ActionIcon>
          </Popover.Target>
          <Popover.Dropdown>
            <div className="overlay-nudge">
              <span />
              {nudgeButton("arrow-up", t("overlay.nudgeUp", "Move up"), 0, -1)}
              <span />
              {nudgeButton("arrow-left", t("overlay.nudgeLeft", "Move left"), -1, 0)}
              {iconButton("x", t("overlay.nudgeReset", "Reset alignment"), resetOverlayNudge, !nudged)}
              {nudgeButton("arrow-right", t("overlay.nudgeRight", "Move right"), 1, 0)}
              <span />
              {nudgeButton("arrow-down", t("overlay.nudgeDown", "Move down"), 0, 1)}
              <span />
            </div>
            <div className="overlay-nudge__readout" data-testid="overlay-nudge-readout">
              {t("overlay.nudgeReadout", "x {{x}} mm, y {{y}} mm", {
                x: overlay.offsetXmm.toFixed(1),
                y: overlay.offsetYmm.toFixed(1),
              })}
              <br />
              {t("overlay.nudgeHint", "Shift: 5 mm steps")}
            </div>
          </Popover.Dropdown>
        </Popover>

        <div className="pdf-viewer-toolbar__divider" />
        {iconButton("zoom-out", t("viewer.zoomOut", "Zoom out"), zoomOverlayOut)}
        <ZoomPercentInput
          percent={overlay.percent}
          label={t("viewer.zoomLevel", "Zoom level")}
          onCommit={setOverlayPercent}
        />
        {iconButton("zoom-in", t("viewer.zoomIn", "Zoom in"), zoomOverlayIn)}
        {iconButton("arrow-left-right", t("viewer.resetZoomFitWidth", "Reset zoom: fit to width"), resetOverlayZoom)}

        <div className="pdf-viewer-toolbar__divider" />
        <Menu shadow="md" position="top" withinPortal>
          <Menu.Target>
            <ActionIcon
              variant="tertiary"
              size="sm"
              aria-label={t("overlay.file", "Document laid over this one")}
              title={t("overlay.file", "Document laid over this one")}
              data-testid="overlay-file"
            >
              <Icon name="file-text" size={ICON_SIZE} />
            </ActionIcon>
          </Menu.Target>
          <Menu.Dropdown>
            {choices.map((choice) => (
              <Menu.Item
                key={choice.id}
                rightSection={choice.id === other?.id ? <Icon name="check" size="0.9rem" /> : undefined}
                onClick={() => setOverlayFile(choice.id)}
              >
                {choice.id === current?.id
                  ? t("overlay.sameFile", "{{name}} (this document)", { name: choice.name })
                  : choice.name}
              </Menu.Item>
            ))}
          </Menu.Dropdown>
        </Menu>
        {iconButton("x", t("overlay.close", "Close overlay"), closeOverlay, false, "overlay-close")}
      </Paper>
    </div>
  );
}
