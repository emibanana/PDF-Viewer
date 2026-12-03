import { useEffect, useState, type ReactNode } from "react";
import { Menu, NumberInput, Paper, Popover, Slider } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { ActionIcon } from "@editor/ui/ActionIcon";
import { Icon, type IconName } from "@editor/ui/Icon";
import { ZoomPercentInput } from "@editor/components/viewer/PdfViewerToolbar";
import { ADDED_COLOUR, REMOVED_COLOUR } from "@editor/services/overlay/overlayComposite";
import {
  OVERLAY_COLOURS,
  closeOverlay,
  nudgeOverlay,
  resetOverlayNudge,
  resetOverlayZoom,
  rotateOverlayFile,
  setOverlayBalance,
  setOverlayColours,
  setOverlayFile,
  setOverlayLinked,
  setOverlayMode,
  setOverlayPage,
  setOverlayPercent,
  swapOverlayFiles,
  useOverlay,
  zoomOverlayIn,
  zoomOverlayOut,
  type OverlaySide,
} from "@editor/services/overlay/overlayStore";
import { useMarkupDockLayout } from "@editor/components/viewer/markups/useMarkupDockLayout";
import { useOverlayDocuments } from "@editor/components/viewer/overlay/useOverlayDocuments";
import { DifferenceLegend } from "@editor/components/viewer/overlay/DifferenceLegend";
import type { SplitChoice } from "@editor/components/viewer/splitView/useSplitChoices";
import "@editor/components/viewer/PdfViewerToolbar.css";
import "@editor/components/viewer/splitView/SplitViewPane.css";
import "@editor/components/viewer/overlay/OverlayPane.css";

const ICON_SIZE = 18;
const NUDGE_MM = 0.5;
const NUDGE_COARSE_MM = 5;

const INPUT_STYLES = {
  input: { width: "3rem", textAlign: "center" as const, fontWeight: 500, fontSize: 13, padding: "0 4px" },
};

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

const rgb = (colour: readonly number[]) => `rgb(${colour.join(",")})`;

/**
 * The overlay compare's floating bar. Two rows of file controls (which document, its page, its
 * rotation) sit either side of the link toggle: while linked, paging either file pages both,
 * always page n against page n. The second row holds what both share: the difference view and
 * its colour key, colours, fade, alignment and zoom.
 */
export function OverlayBar() {
  const { t } = useTranslation();
  const overlay = useOverlay();
  const { choices, a, b } = useOverlayDocuments();
  const { bottomPx } = useMarkupDockLayout();

  const changes = overlay.mode === "changes";
  const linkedMax = Math.max(overlay.pageCountA, overlay.pageCountB, 1);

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

  const fileGroup = (side: OverlaySide, choice: SplitChoice | null): ReactNode => {
    const n = side === "a" ? 1 : 2;
    const page = Math.max(side === "a" ? overlay.pageA : overlay.pageB, 1);
    const count = overlay.linked ? linkedMax : side === "a" ? overlay.pageCountA : overlay.pageCountB;
    const colour = changes
      ? rgb(side === "a" ? REMOVED_COLOUR : ADDED_COLOUR)
      : side === "a"
        ? overlay.oldColour
        : overlay.newColour;
    const go = (target: number) => setOverlayPage(side, Math.min(Math.max(target, 1), Math.max(count, 1)));
    const label = (text: string) => `${text} (${t("overlay.fileN", "File {{n}}", { n })})`;
    return (
      <div className="overlay-bar__file" data-testid={`overlay-file-${side}`}>
        <span className="overlay-bar__dot" style={{ background: colour }} />
        <Menu shadow="md" position="top" withinPortal>
          <Menu.Target>
            <ActionIcon
              variant="tertiary"
              size="sm"
              aria-label={label(t("overlay.chooseFile", "Choose document"))}
              title={label(t("overlay.chooseFile", "Choose document"))}
              data-testid={`overlay-choose-${side}`}
            >
              <Icon name="file-text" size={ICON_SIZE} />
            </ActionIcon>
          </Menu.Target>
          <Menu.Dropdown>
            {choices.map((option) => (
              <Menu.Item
                key={option.id}
                rightSection={option.id === choice?.id ? <Icon name="check" size="0.9rem" /> : undefined}
                onClick={() => setOverlayFile(side, option.id)}
              >
                {option.name}
              </Menu.Item>
            ))}
          </Menu.Dropdown>
        </Menu>
        <span className="split-bar__total overlay-bar__name" title={choice?.name}>
          {choice?.name ?? t("overlay.noFile", "No file")}
        </span>
        {iconButton(
          "chevron-left",
          label(t("viewer.previousPage", "Previous Page")),
          () => go(page - 1),
          !choice || page <= 1,
          `overlay-previous-${side}`,
        )}
        <PageField page={page} pageCount={count} label={label(t("viewer.pageNumber", "Page number"))} onCommit={go} />
        {iconButton(
          "chevron-right",
          label(t("viewer.nextPage", "Next Page")),
          () => go(page + 1),
          !choice || page >= count,
          `overlay-next-${side}`,
        )}
        {choice &&
          iconButton("rotate-ccw", label(t("workbenchBar.rotateLeft", "Rotate Left")), () =>
            rotateOverlayFile(choice.id, -90),
          )}
        {choice &&
          iconButton("rotate-cw", label(t("workbenchBar.rotateRight", "Rotate Right")), () =>
            rotateOverlayFile(choice.id, 90),
          )}
      </div>
    );
  };

  const nudged = overlay.offsetXmm !== 0 || overlay.offsetYmm !== 0;

  return (
    <div className="split-bar-dock" style={{ bottom: `calc(0.5rem + ${bottomPx}px)` }}>
      <Paper
        className="pdf-viewer-toolbar split-bar overlay-bar"
        data-testid="overlay-bar"
        px={10}
        py={6}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <div className="overlay-bar__row">
          {fileGroup("a", a)}
          <ActionIcon
            variant="tertiary"
            size="sm"
            accent={overlay.linked ? "brand" : "neutral"}
            aria-pressed={overlay.linked}
            aria-label={t("overlay.link", "Page both files together")}
            title={t("overlay.link", "Page both files together")}
            onClick={() => setOverlayLinked(!overlay.linked)}
            data-testid="overlay-link"
          >
            <Icon name={overlay.linked ? "link" : "unlink"} size={ICON_SIZE} />
          </ActionIcon>
          {fileGroup("b", b)}
        </div>

        <div className="overlay-bar__row">
          <ActionIcon
            variant="tertiary"
            size="sm"
            accent={changes ? "brand" : "neutral"}
            aria-pressed={changes}
            aria-label={t("overlay.showDifference", "Show difference")}
            title={t("overlay.showDifference", "Show difference")}
            onClick={() => setOverlayMode(changes ? "perFile" : "changes")}
            data-testid="overlay-difference"
          >
            <Icon name="image-compare" size={ICON_SIZE} />
          </ActionIcon>
          <DifferenceLegend
            mode={overlay.mode}
            nameA={a?.name ?? ""}
            nameB={b?.name ?? ""}
            colourA={overlay.oldColour}
            colourB={overlay.newColour}
          />
          <Popover position="top" shadow="md" withinPortal>
            <Popover.Target>
              <ActionIcon
                variant="tertiary"
                size="sm"
                disabled={changes}
                aria-label={t("overlay.colours", "Colours")}
                title={t("overlay.colours", "Colours")}
                data-testid="overlay-colours"
              >
                <Icon name="palette" size={ICON_SIZE} />
              </ActionIcon>
            </Popover.Target>
            <Popover.Dropdown>
              <ColourRow
                label={t("overlay.fileN", "File {{n}}", { n: 1 })}
                value={overlay.oldColour}
                onPick={(oldColour) => setOverlayColours({ oldColour })}
              />
              <ColourRow
                label={t("overlay.fileN", "File {{n}}", { n: 2 })}
                value={overlay.newColour}
                onPick={(newColour) => setOverlayColours({ newColour })}
              />
            </Popover.Dropdown>
          </Popover>
          {iconButton(
            "flip-horizontal-2",
            t("overlay.swap", "Swap file 1 and file 2"),
            () => swapOverlayFiles(a?.id ?? null, b?.id ?? null),
            !a || !b,
            "overlay-swap",
          )}
          <Slider
            aria-label={t("overlay.balance", "Fade between file 1 and file 2")}
            title={t("overlay.balance", "Fade between file 1 and file 2")}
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
                aria-label={t("overlay.nudge", "Align file 2")}
                title={t("overlay.nudge", "Align file 2")}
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
          {iconButton("x", t("overlay.close", "Close overlay"), closeOverlay, false, "overlay-close")}
        </div>
      </Paper>
    </div>
  );
}
