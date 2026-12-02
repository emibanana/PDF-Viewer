import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Group, NumberInput, Portal, Select, Stack, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { Button } from "@editor/ui/Button";
import { Icon } from "@editor/ui/Icon";
import type { MeasureScale, PagePoint } from "@editor/utils/measurementTypes";
import {
  getUnitOptions,
  formatPaperDistance,
  validateRealDistance,
  calculateCalibratedScale,
  generateScaleLabel,
} from "@editor/utils/measurementUtils";
import { getLastCalibrationUnit, setLastCalibrationUnit } from "@editor/utils/measurementPreferences";
import "@editor/components/viewer/ScaleCalibrationDialog.css";

export interface ScaleCalibrationMeasurement {
  start: PagePoint;
  end: PagePoint;
  pdfDistancePts: number;
}

interface ScaleCalibrationDialogProps {
  opened: boolean;
  measurement: ScaleCalibrationMeasurement | null;
  defaultUnit: string;
  onApplyScale: (scale: MeasureScale) => void;
  onClose: () => void;
}

const PANEL_WIDTH = 340;
const EDGE_MARGIN = 8;
const HEADER_HEIGHT = 40;
const FIRST_OFFSET = { right: 24, top: 72 };

interface Position {
  left: number;
  top: number;
}

/** Keeps the title bar inside the window, so the panel can always be grabbed again. */
function clampToWindow(position: Position): Position {
  const maxLeft = Math.max(EDGE_MARGIN, window.innerWidth - PANEL_WIDTH - EDGE_MARGIN);
  const maxTop = Math.max(EDGE_MARGIN, window.innerHeight - HEADER_HEIGHT - EDGE_MARGIN);
  return {
    left: Math.min(Math.max(position.left, EDGE_MARGIN), maxLeft),
    top: Math.min(Math.max(position.top, EDGE_MARGIN), maxTop),
  };
}

function firstPosition(): Position {
  return clampToWindow({ left: window.innerWidth - PANEL_WIDTH - FIRST_OFFSET.right, top: FIRST_OFFSET.top });
}

/**
 * Asks for the real distance of the two calibration points. A floating panel the user can drag
 * by its title bar, not a modal: the page it measures stays visible and scrollable, and so does
 * the line just drawn on it. It starts beside the page rather than over it, and keeps its
 * position for the rest of the session.
 */
export function ScaleCalibrationDialog({
  opened,
  measurement,
  defaultUnit,
  onApplyScale,
  onClose,
}: ScaleCalibrationDialogProps) {
  const { t } = useTranslation();
  const [realDistance, setRealDistance] = useState<number | null>(null);
  const [unit, setUnit] = useState(() => getLastCalibrationUnit(defaultUnit));
  const [error, setError] = useState<string | null>(null);
  const [position, setPosition] = useState<Position>(firstPosition);
  const wasOpenedRef = useRef(opened);
  const drag = useRef<{ dx: number; dy: number } | null>(null);

  const previewScale = useMemo(() => {
    if (measurement == null || realDistance == null) return null;
    try {
      return calculateCalibratedScale(measurement.pdfDistancePts, realDistance, unit);
    } catch {
      return null;
    }
  }, [measurement, realDistance, unit]);

  useEffect(() => {
    const isOpening = opened && !wasOpenedRef.current;
    wasOpenedRef.current = opened;
    if (!isOpening) return;
    setRealDistance(null);
    setUnit(getLastCalibrationUnit(defaultUnit));
    setError(null);
    setPosition((current) => clampToWindow(current));
  }, [opened, defaultUnit]);

  useEffect(() => {
    if (!opened) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    const onResize = () => setPosition((current) => clampToWindow(current));
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onResize);
    };
  }, [opened, onClose]);

  const onTitlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || (event.target as Element).closest("button")) return;
    drag.current = { dx: event.clientX - position.left, dy: event.clientY - position.top };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onTitlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const grab = drag.current;
    if (!grab) return;
    setPosition(clampToWindow({ left: event.clientX - grab.dx, top: event.clientY - grab.dy }));
  };
  const onTitlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    drag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };

  const handleRealDistanceChange = (value: number | string | null) => {
    setError(null);
    setRealDistance(validateRealDistance(value));
  };

  const handleUnitChange = (newUnit: string | null) => {
    if (newUnit == null) return;
    setUnit(newUnit);
    setLastCalibrationUnit(newUnit);
    setError(null);
  };

  const handleApply = () => {
    if (measurement == null || realDistance == null) {
      setError(t("scaleSettings.calibrationDistanceRequired", "Enter a real-world distance greater than zero"));
      return;
    }
    try {
      const scale = calculateCalibratedScale(measurement.pdfDistancePts, realDistance, unit);
      setLastCalibrationUnit(unit);
      onApplyScale(scale);
    } catch (err) {
      console.error("[Calibration] Failed to apply:", err);
      setError(t("scaleSettings.calibrationInvalid", "Unable to calculate scale from this measurement"));
    }
  };

  if (!opened) return null;
  return (
    <Portal>
      <div
        className="calibration-dialog"
        role="dialog"
        aria-label={t("scaleSettings.calibrationTitle", "Calibrate Scale")}
        data-testid="calibration-dialog"
        style={{ left: position.left, top: position.top, width: PANEL_WIDTH }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.target as Element).tagName === "INPUT") handleApply();
        }}
      >
        <div
          className="calibration-dialog__title"
          data-testid="calibration-dialog-title"
          onPointerDown={onTitlePointerDown}
          onPointerMove={onTitlePointerMove}
          onPointerUp={onTitlePointerUp}
          onPointerCancel={onTitlePointerUp}
        >
          <span>{t("scaleSettings.calibrationTitle", "Calibrate Scale")}</span>
          <button
            type="button"
            className="calibration-dialog__close"
            aria-label={t("common.close", "Close")}
            onClick={onClose}
          >
            <Icon name="x" size={16} />
          </button>
        </div>
        <Stack gap="md" className="calibration-dialog__body">
          {measurement && (
            <Text size="sm" c="dimmed">
              {t("scaleSettings.calibrationPaperDistance", "Measured page distance: {{distance}}", {
                distance: formatPaperDistance(measurement.pdfDistancePts),
              })}
            </Text>
          )}
          <Group grow align="flex-start">
            <NumberInput
              label={t("scaleSettings.realDistance", "Real-world distance")}
              placeholder={t("scaleSettings.realDistancePlaceholder", "e.g., 5 (actual distance in {{unit}})", { unit })}
              value={realDistance ?? undefined}
              onChange={handleRealDistanceChange}
              min={0}
              step={0.1}
              decimalScale={4}
              error={error}
              data-autofocus
            />
            <Select
              label={t("scaleSettings.unit", "Unit")}
              data={getUnitOptions(t)}
              value={unit}
              onChange={handleUnitChange}
              searchable
              comboboxProps={{ withinPortal: true, zIndex: 1000 }}
            />
          </Group>
          {previewScale && (
            <Text size="sm" c="blue">
              {t("scaleSettings.calculatedScale", "Calculated scale (1 page unit = X real units)")}:{" "}
              {generateScaleLabel(previewScale.ratio, previewScale.unit)}
            </Text>
          )}
          <Group justify="flex-end">
            <Button variant="secondary" onClick={onClose}>
              {t("common.cancel", "Cancel")}
            </Button>
            <Button onClick={handleApply}>{t("scaleSettings.applyCalibration", "Apply Calibration")}</Button>
          </Group>
        </Stack>
      </div>
    </Portal>
  );
}
