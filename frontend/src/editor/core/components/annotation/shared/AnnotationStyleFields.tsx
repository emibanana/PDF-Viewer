import { ColorSwatch, Group, Select, Text } from "@mantine/core";
import { PdfAnnotationLineEnding } from "@embedpdf/models";
import { useTranslation } from "react-i18next";
import { SegmentedControl } from "@editor/ui/SegmentedControl";
import {
  COLOR_PRESETS,
  LINE_ENDING_VALUES,
  type LineStyleKind,
} from "@editor/components/annotation/shared/annotationStyle";

/** One-click colours, so a common colour never needs the full picker. */
export function ColorPresetRow({
  value,
  onPick,
}: {
  value: string;
  onPick: (color: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <Group
      gap={4}
      wrap="wrap"
      role="group"
      aria-label={t("annotation.colorPresets", "Preset colours")}
    >
      {COLOR_PRESETS.map((color) => (
        <ColorSwatch
          key={color}
          component="button"
          type="button"
          color={color}
          size={18}
          withShadow={false}
          aria-label={color}
          aria-pressed={value.toLowerCase() === color}
          onClick={() => onPick(color)}
          style={{
            cursor: "pointer",
            border:
              value.toLowerCase() === color
                ? "2px solid var(--c-primary)"
                : "1px solid var(--c-border-strong)",
          }}
        />
      ))}
    </Group>
  );
}

export function LineStyleField({
  value,
  onChange,
}: {
  value: LineStyleKind;
  onChange: (style: LineStyleKind) => void;
}) {
  const { t } = useTranslation();
  return (
    <div>
      <Text size="xs" c="dimmed" mb={4}>
        {t("annotation.lineStyleLabel", "Line type")}
      </Text>
      <SegmentedControl
        size="xs"
        fullWidth
        value={value}
        onChange={onChange}
        options={[
          { value: "solid", label: t("annotation.lineSolid", "Solid") },
          { value: "dashed", label: t("annotation.lineDashed", "Dashed") },
          { value: "dotted", label: t("annotation.lineDotted", "Dotted") },
        ]}
      />
    </div>
  );
}

function useEndingLabels(): Record<PdfAnnotationLineEnding, string> {
  const { t } = useTranslation();
  return {
    [PdfAnnotationLineEnding.None]: t("annotation.endingNone", "None"),
    [PdfAnnotationLineEnding.OpenArrow]: t(
      "annotation.endingOpenArrow",
      "Open arrow",
    ),
    [PdfAnnotationLineEnding.ClosedArrow]: t(
      "annotation.endingClosedArrow",
      "Closed arrow",
    ),
    [PdfAnnotationLineEnding.ROpenArrow]: t(
      "annotation.endingROpenArrow",
      "Open arrow (reversed)",
    ),
    [PdfAnnotationLineEnding.RClosedArrow]: t(
      "annotation.endingRClosedArrow",
      "Closed arrow (reversed)",
    ),
    [PdfAnnotationLineEnding.Circle]: t("annotation.endingCircle", "Circle"),
    [PdfAnnotationLineEnding.Square]: t("annotation.endingSquare", "Square"),
    [PdfAnnotationLineEnding.Diamond]: t("annotation.endingDiamond", "Diamond"),
    [PdfAnnotationLineEnding.Butt]: t("annotation.endingButt", "Bar"),
    [PdfAnnotationLineEnding.Slash]: t("annotation.endingSlash", "Slash"),
    [PdfAnnotationLineEnding.Unknown]: t("annotation.endingNone", "None"),
  };
}

export function LineEndingFields({
  start,
  end,
  onChange,
}: {
  start: PdfAnnotationLineEnding;
  end: PdfAnnotationLineEnding;
  onChange: (endings: {
    start: PdfAnnotationLineEnding;
    end: PdfAnnotationLineEnding;
  }) => void;
}) {
  const { t } = useTranslation();
  const labels = useEndingLabels();
  const data = LINE_ENDING_VALUES.map((value) => ({
    value: String(value),
    label: labels[value],
  }));
  return (
    <Group gap="xs" grow align="flex-start">
      <Select
        size="xs"
        label={t("annotation.lineStartLabel", "Start")}
        data={data}
        value={String(start)}
        allowDeselect={false}
        comboboxProps={{ withinPortal: true }}
        onChange={(next) =>
          next != null && onChange({ start: Number(next), end })
        }
      />
      <Select
        size="xs"
        label={t("annotation.lineEndLabel", "End")}
        data={data}
        value={String(end)}
        allowDeselect={false}
        comboboxProps={{ withinPortal: true }}
        onChange={(next) =>
          next != null && onChange({ start, end: Number(next) })
        }
      />
    </Group>
  );
}
