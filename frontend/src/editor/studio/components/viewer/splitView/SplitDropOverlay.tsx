import { useTranslation } from "react-i18next";
import { Icon } from "@editor/ui/Icon";

/** Marks the pane a dragged-in file will open in. It lets pointer events through so it never ends the drag it shows. */
export function SplitDropOverlay() {
  const { t } = useTranslation();
  return (
    <div className="split-drop-overlay" aria-live="polite" data-testid="split-drop-overlay">
      <Icon name="file-up" size="2rem" />
      {t("splitView.dropHere", "Drop a PDF to open it in this window")}
    </div>
  );
}
