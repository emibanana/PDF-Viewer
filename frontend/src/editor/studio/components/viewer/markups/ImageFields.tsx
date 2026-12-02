import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@editor/ui/Button";
import { FormField } from "@editor/ui/FormField";
import { Icon } from "@editor/ui/Icon";
import { NumberInput } from "@editor/ui/NumberInput";
import {
  MAX_BORDER_WIDTH,
  NO_CROP,
  getImageEdit,
  replaceImageMarkup,
  updateImageMarkup,
  type ImageCrop,
} from "@editor/services/markups/imageMarkup";
import { followImageCrop, startImageCrop, stopImageCrop, useImageCropMode } from "@editor/services/markups/imageCropStore";
import { BufferedColor, BufferedOpacity } from "@editor/components/viewer/markups/AppearanceFields";
import { useBufferedValue } from "@editor/components/viewer/markups/useBufferedValue";

const CROP_SIDES: readonly (keyof ImageCrop)[] = ["left", "top", "right", "bottom"];
const MAX_CROP_PERCENT = 90;

function BufferedNumber({
  label,
  value,
  max,
  suffix,
  onCommit,
  testId,
}: {
  label: string;
  value: number;
  max: number;
  suffix?: string;
  onCommit: (value: number) => void;
  testId: string;
}) {
  const [shown, change, flush] = useBufferedValue<number>(value, onCommit);
  return (
    <FormField label={label}>
      <NumberInput
        inputSize="sm"
        value={shown}
        min={0}
        max={max}
        step={1}
        decimalScale={1}
        clampBehavior="blur"
        allowNegative={false}
        suffix={suffix}
        onChange={(next) => {
          if (typeof next === "number") change(next);
        }}
        onBlur={flush}
        data-testid={testId}
      />
    </FormField>
  );
}

/**
 * Border, opacity, crop and replace for the selected image markup. Each change redraws the
 * picture and swaps the markup for the new one (see `updateImageMarkup`), so key the panel by
 * annotation id: it remounts on the replacement and reads the settings back.
 */
export function ImageFields({ annotationId }: { annotationId: string }) {
  const { t } = useTranslation();
  const fileInput = useRef<HTMLInputElement>(null);
  const edit = getImageEdit(annotationId);
  const cropMode = useImageCropMode();
  const cropping = cropMode?.annotationId === annotationId;
  const crop = (cropping && cropMode.draft) || edit.crop;
  const cropped = CROP_SIDES.some((side) => crop[side] > 0);
  const apply = (done: Promise<string | null>) => void done.then((id) => followImageCrop(annotationId, id));
  const sideLabels: Record<keyof ImageCrop, string> = {
    left: t("markups.image.cropLeft", "Crop left"),
    top: t("markups.image.cropTop", "Crop top"),
    right: t("markups.image.cropRight", "Crop right"),
    bottom: t("markups.image.cropBottom", "Crop bottom"),
  };

  return (
    <div className="markups-fields" data-testid="markups-image-fields">
      <BufferedNumber
        label={t("markups.image.borderWidth", "Border width")}
        value={edit.borderWidth}
        max={MAX_BORDER_WIDTH}
        onCommit={(borderWidth) => apply(updateImageMarkup(annotationId, { borderWidth }))}
        testId="markups-image-border-width"
      />
      {edit.borderWidth > 0 && (
        <BufferedColor
          label={t("markups.image.borderColor", "Border colour")}
          value={edit.borderColor}
          onCommit={(borderColor) => apply(updateImageMarkup(annotationId, { borderColor }))}
        />
      )}
      <BufferedOpacity value={edit.opacity} onCommit={(opacity) => apply(updateImageMarkup(annotationId, { opacity }))} />
      {CROP_SIDES.map((side) => (
        <BufferedNumber
          key={side}
          label={sideLabels[side]}
          value={Math.round(crop[side] * 1000) / 10}
          max={MAX_CROP_PERCENT}
          suffix=" %"
          onCommit={(percent) =>
            apply(updateImageMarkup(annotationId, { crop: { ...edit.crop, [side]: percent / 100 }, cropSide: side }))
          }
          testId={`markups-image-crop-${side}`}
        />
      ))}
      <div className="markups-dock__tools">
        <Button
          size="sm"
          variant="secondary"
          leftSection={<Icon name="replace" size="1rem" />}
          onClick={() => fileInput.current?.click()}
          data-testid="markups-image-replace"
        >
          {t("markups.image.replace", "Replace image")}
        </Button>
        <Button
          size="sm"
          variant={cropping ? "primary" : "secondary"}
          leftSection={<Icon name="crop" size="1rem" />}
          onClick={() => (cropping ? stopImageCrop() : startImageCrop(annotationId))}
          data-testid="markups-image-crop-mode"
        >
          {cropping ? t("markups.image.cropDone", "Done cropping") : t("markups.image.cropOnPage", "Crop on page")}
        </Button>
        {cropped && (
          <Button
            size="sm"
            variant="tertiary"
            leftSection={<Icon name="crop" size="1rem" />}
            onClick={() => apply(updateImageMarkup(annotationId, { crop: NO_CROP }))}
            data-testid="markups-image-reset-crop"
          >
            {t("markups.image.resetCrop", "Reset crop")}
          </Button>
        )}
      </div>
      <input
        ref={fileInput}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,image/bmp"
        hidden
        data-testid="markups-image-file"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) apply(replaceImageMarkup(annotationId, file));
        }}
      />
      {cropping && <p className="markups-hint">{t("markups.image.cropHint", "Drag the handles on the page. Enter keeps the crop, Esc restores it.")}</p>}
    </div>
  );
}
