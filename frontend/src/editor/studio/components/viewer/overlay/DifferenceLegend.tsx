import { Popover } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { ActionIcon } from "@editor/ui/ActionIcon";
import { Icon } from "@editor/ui/Icon";
import { ADDED_COLOUR, REMOVED_COLOUR } from "@editor/services/overlay/overlayComposite";
import type { OverlayMode } from "@editor/services/overlay/overlayStore";
import "@editor/components/viewer/overlay/DifferenceLegend.css";

const rgb = (colour: readonly number[]) => `rgb(${colour.join(",")})`;
const UNCHANGED_COLOUR = "#bbb";

interface DifferenceLegendProps {
  /** `perFile`: one colour per document. `changes`: what was removed, added and kept. */
  mode: OverlayMode;
  /** The documents' names: file 1 is the base, file 2 the one compared against it. */
  nameA: string;
  nameB: string;
  /** Ink colours of the two documents in `perFile` mode. */
  colourA?: string;
  colourB?: string;
}

/** The question-mark button of the compare bars; opens a key to the colours on the page. */
export function DifferenceLegend({ mode, nameA, nameB, colourA, colourB }: DifferenceLegendProps) {
  const { t } = useTranslation();
  const items =
    mode === "perFile" && colourA && colourB
      ? [
          { colour: colourA, label: t("overlay.legendFile1", "File 1: {{name}}", { name: nameA }) },
          { colour: colourB, label: t("overlay.legendFile2", "File 2: {{name}}", { name: nameB }) },
          { colour: "#000", label: t("overlay.legendBoth", "Dark: in both files") },
        ]
      : [
          { colour: rgb(REMOVED_COLOUR), label: t("overlay.legendRemoved", "Only in file 1: {{name}}", { name: nameA }) },
          { colour: rgb(ADDED_COLOUR), label: t("overlay.legendAdded", "Only in file 2: {{name}}", { name: nameB }) },
          { colour: UNCHANGED_COLOUR, label: t("overlay.legendUnchanged", "Grey: in both files") },
        ];
  const title = t("overlay.legend", "Colour key");

  return (
    <Popover position="top" shadow="md" withinPortal>
      <Popover.Target>
        <ActionIcon variant="tertiary" size="sm" aria-label={title} title={title} data-testid="compare-legend">
          <Icon name="circle-question-mark" size={18} />
        </ActionIcon>
      </Popover.Target>
      <Popover.Dropdown>
        <div className="difference-legend" data-testid="compare-legend-panel">
          <div className="difference-legend__title">{title}</div>
          {items.map((item) => (
            <div className="difference-legend__item" key={item.label}>
              <span className="difference-legend__swatch" style={{ background: item.colour }} />
              {item.label}
            </div>
          ))}
        </div>
      </Popover.Dropdown>
    </Popover>
  );
}
