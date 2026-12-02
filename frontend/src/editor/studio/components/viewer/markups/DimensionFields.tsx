import { useTranslation } from "react-i18next";
import { FormField } from "@editor/ui/FormField";
import { NumberInput } from "@editor/ui/NumberInput";
import { SegmentedControl } from "@editor/ui/SegmentedControl";
import { dimensionStyleOf } from "@editor/services/markups/dimensionLayout";
import type { CaptionPlacement } from "@editor/services/markups/markupModel";
import { PAPER_SCALE } from "@editor/services/markups/measureMath";
import type { PropertyAnnotation } from "@editor/services/markups/propertyPatches";
import { useBufferedValue } from "@editor/components/viewer/markups/useBufferedValue";
import type { DimensionStyle } from "@editor/services/markups/dimensionGeometry";

/** Millimetres of paper in one page point: distances on the sheet are shown in mm, as everything else here is metric. */
const MM_PER_POINT = PAPER_SCALE.factor;

interface PaperDistanceProps {
  label: string;
  points: number;
  allowNegative: boolean;
  onCommit: (points: number) => void;
}

function PaperDistance({ label, points, allowNegative, onCommit }: PaperDistanceProps) {
  const [shown, change, flush] = useBufferedValue<number | string>(Math.round(points * MM_PER_POINT * 100) / 100, (next) => {
    if (typeof next === "number") onCommit(next / MM_PER_POINT);
  });
  return (
    <FormField label={label}>
      <NumberInput
        inputSize="sm"
        value={shown}
        step={0.5}
        decimalScale={2}
        allowNegative={allowNegative}
        suffix=" mm"
        onChange={change}
        onBlur={flush}
      />
    </FormField>
  );
}

interface DimensionFieldsProps {
  annotation: PropertyAnnotation;
  onChange: (change: Partial<Pick<DimensionStyle, "leader" | "extension" | "caption">>) => void;
}

/** How far the dimension line sits from the measured points, how far the leaders run past it, and where the value is written. */
export function DimensionFields({ annotation, onChange }: DimensionFieldsProps) {
  const { t } = useTranslation();
  const { leader, extension, caption } = dimensionStyleOf(annotation);
  return (
    <div className="markups-fields" data-testid="markups-dimension-fields">
      <PaperDistance
        label={t("markups.props.offset", "Offset")}
        points={leader}
        allowNegative
        onCommit={(next) => onChange({ leader: next })}
      />
      <PaperDistance
        label={t("markups.props.extension", "Extension")}
        points={extension}
        allowNegative={false}
        onCommit={(next) => onChange({ extension: next })}
      />
      <FormField label={t("markups.props.caption", "Value")}>
        <SegmentedControl<CaptionPlacement>
          size="sm"
          fullWidth
          ariaLabel={t("markups.props.caption", "Value")}
          value={caption}
          onChange={(next) => onChange({ caption: next })}
          options={[
            { value: "inline", label: t("markups.props.captionInline", "On line") },
            { value: "top", label: t("markups.props.captionTop", "Above") },
            { value: "none", label: t("markups.props.captionNone", "Hidden") },
          ]}
        />
      </FormField>
    </div>
  );
}
