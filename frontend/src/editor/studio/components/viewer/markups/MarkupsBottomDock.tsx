import { useTranslation } from "react-i18next";
import {
  getMarkupsUiState,
  setMarkupsUi,
  useMarkupsUi,
} from "@editor/services/markups/markupsUiStore";
import { useSplitView } from "@editor/services/splitView/splitViewStore";
import { useDockResize } from "@editor/components/viewer/markups/useDockResize";
import { MarkupsList } from "@editor/components/viewer/markups/MarkupsList";
import { MarkupsPopoutHost } from "@editor/components/viewer/markups/MarkupsPopoutHost";
import { openMarkupsPopout } from "@editor/services/markups/openPopout";
import { useLocalListSource } from "@editor/services/markups/useLocalListSource";
import "@editor/components/viewer/markups/MarkupsDocks.css";

/**
 * Opens the Markups List at the selected markup's row; null while a comparison view hides the
 * list. A fresh list has no filter that could hide the row, and scrolls to the selection.
 */
export function useShowInMarkupsList(): (() => void) | null {
  const splitOpen = useSplitView().open;
  if (splitOpen) return null;
  return () =>
    setMarkupsUi({
      bottomDockOpen: true,
      listReveals: getMarkupsUiState().listReveals + 1,
    });
}

function DockList() {
  const { t } = useTranslation();
  const source = useLocalListSource();
  const reveals = useMarkupsUi((state) => state.listReveals);
  return (
    <MarkupsList
      key={reveals}
      source={source}
      onClose={() => setMarkupsUi({ bottomDockOpen: false })}
      onPopOut={() =>
        void openMarkupsPopout(t("markups.bar.list", "Markups List"))
      }
    />
  );
}

/** The Markups List dock under the pages, and the feed for its pop-out window. */
export function MarkupsBottomDock() {
  const { t } = useTranslation();
  const open = useMarkupsUi((state) => state.bottomDockOpen);
  const height = useMarkupsUi((state) => state.bottomDockHeight);
  const startResize = useDockResize(
    "y",
    -1,
    () => getMarkupsUiState().bottomDockHeight,
    (size) => setMarkupsUi({ bottomDockHeight: size }),
  );
  return (
    <>
      <MarkupsPopoutHost />
      {open && (
        <section
          className="markups-dock markups-dock--bottom"
          style={{ height }}
          aria-label={t("markups.bar.list", "Markups List")}
          data-testid="markups-bottom-dock"
        >
          <div
            className="markups-dock__resize markups-dock__resize--vertical"
            onPointerDown={startResize}
          />
          <DockList />
        </section>
      )}
    </>
  );
}
