import { ZoomMode } from "@embedpdf/plugin-zoom/react";
import { useTranslation } from "react-i18next";
import { usePreferences } from "@editor/contexts/PreferencesContext";
import { defaultZoomLevel } from "@editor/components/viewer/defaultZoom";
import type { IconName } from "@editor/ui/Icon";

/** What the viewer's reset-zoom button returns to, with its icon and label. */
export function useResetZoom(): {
  level: ReturnType<typeof defaultZoomLevel>;
  icon: IconName;
  label: string;
} {
  const { t } = useTranslation();
  const { preferences } = usePreferences();
  // Resetting returns to the zoom documents open at, as set in the View menu.
  const level = defaultZoomLevel(preferences.defaultViewerZoom);
  if (level === ZoomMode.FitPage) {
    return {
      level,
      icon: "fit-page",
      label: t("viewer.resetZoomFitPage", "Reset zoom: fit to page"),
    };
  }
  if (level === ZoomMode.FitWidth) {
    return {
      level,
      icon: "fit-width",
      label: t("viewer.resetZoomFitWidth", "Reset zoom: fit to width"),
    };
  }
  return {
    level,
    icon: "scan",
    label: t("viewer.resetZoomPercent", "Reset zoom: {{percent}}%", {
      percent: Math.round(Number(level) * 100),
    }),
  };
}
