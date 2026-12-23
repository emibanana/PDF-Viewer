import { useEffect, useState } from "react";
import { ColorPicker } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { Icon } from "@editor/ui/Icon";
import "@editor/ui/ColorPalette.css";

const GREYS = [
  "#ffffff",
  "#f2f2f2",
  "#d9d9d9",
  "#bfbfbf",
  "#a6a6a6",
  "#7f7f7f",
  "#595959",
  "#404040",
  "#262626",
  "#000000",
];
const VIVID = [
  "#e53935",
  "#fb8c00",
  "#fdd835",
  "#7cb342",
  "#43a047",
  "#00acc1",
  "#1e88e5",
  "#3949ab",
  "#8e24aa",
  "#d81b60",
];

/** `hex` moved `share` of the way to white (255) or black (0). */
function mix(hex: string, toward: 0 | 255, share: number): string {
  const channels = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
  return `#${channels
    .map((c) =>
      Math.round(c + (toward - c) * share)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

/** Row by row: greys, the vivid hues, then each hue's tints and shades. */
export const PALETTE_COLORS: readonly string[] = [
  ...GREYS,
  ...VIVID,
  ...[0.8, 0.6, 0.4].flatMap((share) => VIVID.map((c) => mix(c, 255, share))),
  ...[0.25, 0.5].flatMap((share) => VIVID.map((c) => mix(c, 0, share))),
];

const FULL_HEX = /^#[0-9a-f]{6}$/i;

/**
 * The app's colour chooser: a matrix of common colours, with the free picker
 * folded away under "More colours".
 *
 * `onPreview` follows a drag in the free picker live; `onPick` fires once per
 * choice, so commit anything expensive there.
 */
export function ColorPalette({
  value,
  onPick,
  onPreview,
}: {
  value: string;
  onPick: (color: string) => void;
  onPreview?: (color: string) => void;
}) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const [shown, setShown] = useState(value);
  useEffect(() => setShown(value), [value]);
  const preview = (color: string) => {
    setShown(color);
    onPreview?.(color);
  };
  const current = shown.toLowerCase();

  return (
    <div className="sui-palette">
      <div
        className="sui-palette__grid"
        role="group"
        aria-label={t("colorPicker.palette", "Common colors")}
      >
        {PALETTE_COLORS.map((color) => (
          <button
            key={color}
            type="button"
            className="sui-palette__swatch"
            style={{ backgroundColor: color }}
            title={color}
            aria-label={color}
            aria-pressed={current === color}
            onClick={() => {
              preview(color);
              onPick(color);
            }}
          />
        ))}
      </div>
      <button
        type="button"
        className="sui-palette__more"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        <Icon
          name={expanded ? "chevron-down" : "chevron-right"}
          size="0.9rem"
        />
        {t("colorPicker.more", "More colors")}
      </button>
      {expanded && (
        <ColorPicker
          format="hex"
          fullWidth
          size="sm"
          value={FULL_HEX.test(shown) ? shown : "#000000"}
          onChange={preview}
          onChangeEnd={onPick}
          saturationLabel={t(
            "colorPicker.saturation",
            "Saturation and brightness",
          )}
          hueLabel={t("colorPicker.hue", "Hue")}
        />
      )}
    </div>
  );
}
