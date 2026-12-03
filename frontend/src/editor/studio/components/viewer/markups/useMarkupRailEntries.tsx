import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Icon } from "@editor/ui/Icon";
import type { QuickNavEntry } from "@editor/components/shared/quickNav/QuickNavRailBase";
import { selectReaderNavTab, useReaderNav } from "@editor/utils/readerNavStore";
import { setMarkupsUi, toggleBottomDock, useMarkupsUi } from "@editor/services/markups/markupsUiStore";
import { toggleSplitView, useSplitView } from "@editor/services/splitView/splitViewStore";
import { closeOverlay, toggleOverlay, useOverlayOpen } from "@editor/services/overlay/overlayStore";

const SIZE = "1.125rem";

/**
 * The markup entries of the left rail: Search and Measure open their panels in the left panel,
 * Markups List shows or hides the list under the pages, Split view shows or hides a second
 * document beside the viewer, and Overlay pages replaces the viewer with two documents' pages
 * laid over each other. They share the viewer's area, so opening one closes the other. The
 * Markups List describes the viewer's document only, so it is closed and unavailable while
 * either comparison view is open.
 */
export function useMarkupRailEntries(): QuickNavEntry[] {
  const { t } = useTranslation();
  const readerNav = useReaderNav();
  const listOpen = useMarkupsUi((state) => state.bottomDockOpen);
  const splitOpen = useSplitView().open;
  const overlayOpen = useOverlayOpen() && !splitOpen;
  const comparing = splitOpen || overlayOpen;
  useEffect(() => {
    if (comparing) setMarkupsUi({ bottomDockOpen: false });
  }, [comparing, listOpen]);
  return [
    {
      id: "reader-search",
      label: t("searchPanel.title", "Search"),
      icon: <Icon name="search" size={SIZE} />,
      current: readerNav.open && readerNav.tab === "search",
      testId: "search-rail",
      onClick: () => selectReaderNavTab("search"),
    },
    {
      id: "markups-measure",
      label: t("markups.bar.properties", "Measure"),
      icon: <Icon name="ruler" size={SIZE} />,
      current: readerNav.open && readerNav.tab === "measure",
      testId: "markups-measure-rail",
      onClick: () => selectReaderNavTab("measure"),
    },
    {
      id: "markups-list",
      label: t("markups.bar.list", "Markups List"),
      icon: <Icon name="table-of-contents" size={SIZE} />,
      pressed: listOpen,
      disabled: comparing,
      reason: comparing ? t("markups.list.unavailableComparing", "Not available in split view or overlay") : undefined,
      testId: "markups-list-rail",
      onClick: toggleBottomDock,
    },
    {
      id: "split-view",
      label: t("splitView.title", "Split view"),
      icon: <Icon name="columns-2" size={SIZE} />,
      pressed: splitOpen,
      testId: "split-view-rail",
      onClick: () => {
        closeOverlay();
        toggleSplitView();
      },
    },
    {
      id: "overlay-pages",
      label: t("overlay.title", "Overlay pages"),
      icon: <Icon name="overlay-pages" size={SIZE} />,
      pressed: overlayOpen,
      testId: "overlay-rail",
      onClick: toggleOverlay,
    },
  ];
}
