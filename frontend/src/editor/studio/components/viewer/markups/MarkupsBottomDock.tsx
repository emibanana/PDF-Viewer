import { useTranslation } from "react-i18next";
import {
  getMarkupsUiState,
  setMarkupsUi,
  useMarkupsUi,
} from "@editor/services/markups/markupsUiStore";
import { useSplitView } from "@editor/services/splitView/splitViewStore";
import { useDockResize } from "@editor/components/viewer/markups/useDockResize";
import { MarkupsList } from "@editor/components/viewer/markups/MarkupsList";
import type { MarkupsListToggle } from "@editor-core/components/viewer/markups/MarkupsBottomDock";
import { MarkupsPopoutHost } from "@editor/components/viewer/markups/MarkupsPopoutHost";
import { openMarkupsPopout } from "@editor/services/markups/openPopout";
import { useLocalListSource } from "@editor/services/markups/useLocalListSource";
import "@editor/components/viewer/markups/MarkupsDocks.css";

/**
 * Opens the Markups List at the selected markup's row, or closes it; null while a comparison view
 * hides the list. A fresh list has no filter that could hide the row, and scrolls to the selection.
 */
export function useMarkupsListToggle(): MarkupsListToggle | null {
  const splitOpen = useSplitView().open;
  const open = useMarkupsUi((state) => state.bottomDockOpen);
  if (splitOpen) return null;
  return { open, toggle: () => setMarkupsUi({ bottomDockOpen: !open }) };
}

function DockList() {
  const { t } = useTranslation();
  const source = useLocalListSource();
  return (
    <MarkupsList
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
