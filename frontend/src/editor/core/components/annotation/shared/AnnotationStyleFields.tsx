import { Group, Select, Text } from "@mantine/core";
import { PdfAnnotationLineEnding } from "@embedpdf/models";
import { useTranslation } from "react-i18next";
import {
  LINE_ENDING_VALUES,
  LINE_STYLE_DASHES,
  LINE_STYLE_KINDS,
  type LineStyleKind,
} from "@editor/components/annotation/shared/annotationStyle";

function useLineStyleLabels(): Record<LineStyleKind, string> {
  const { t } = useTranslation();
  return {
    solid: t("annotation.lineSolid", "Solid"),
    dashed: t("annotation.lineDashed", "Dashed"),
    shortDash: t("annotation.lineShortDash", "Short dash"),
    longDash: t("annotation.lineLongDash", "Long dash"),
    dotted: t("annotation.lineDotted", "Dotted"),
    dashDot: t("annotation.lineDashDot", "Dash dot"),
    dashDotDot: t("annotation.lineDashDotDot", "Dash dot dot"),
    longDashDot: t("annotation.lineLongDashDot", "Long dash dot"),
    longDashShortDash: t(
      "annotation.lineLongDashShortDash",
      "Long dash short dash",
    ),
  };
}

function LineSample({ style }: { style: LineStyleKind }) {
  return (
    <svg width="56" height="10" aria-hidden="true" style={{ flexShrink: 0 }}>
      <line
        x1="0"
        x2="56"
        y1="5"
        y2="5"
        stroke="currentColor"
        strokeWidth="2"
        strokeDasharray={LINE_STYLE_DASHES[style]
          .map((length) => length * 2)
          .join(" ")}
      />
    </svg>
  );
}

/** Every line style, each shown as the line it draws. */
export function LineStyleSelect({
  value,
  onChange,
  ...rest
}: {
  value: LineStyleKind;
  onChange: (style: LineStyleKind) => void;
  id?: string;
  label?: string;
  "aria-label"?: string;
}) {
  const labels = useLineStyleLabels();
  return (
    <Select
      size="xs"
      data={LINE_STYLE_KINDS.map((kind) => ({
        value: kind,
        label: labels[kind],
      }))}
      value={value}
      allowDeselect={false}
      maxDropdownHeight={320}
      leftSection={<LineSample style={value} />}
      leftSectionWidth={72}
      leftSectionPointerEvents="none"
      renderOption={({ option }) => (
        <Group gap="xs" wrap="nowrap">
          <LineSample style={option.value as LineStyleKind} />
          <Text size="xs">{option.label}</Text>
        </Group>
      )}
      onChange={(next) => next && onChange(next as LineStyleKind)}
      {...rest}
    />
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
    <LineStyleSelect
      label={t("annotation.lineStyleLabel", "Line type")}
      value={value}
      onChange={onChange}
    />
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
