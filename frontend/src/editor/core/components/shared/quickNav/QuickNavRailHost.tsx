import { useTranslation } from "react-i18next";
import type { ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { QuickNavRailContainer } from "@editor/components/shared/quickNav/QuickNavRailContainer";
import type { QuickNavEntry } from "@editor/components/shared/quickNav/QuickNavRailBase";
import type { ToolId } from "@editor/types/toolId";
import { useQuickNavHost } from "@editor/contexts/QuickNavHostContext";
import { requestReaderMode } from "@editor/utils/pendingReaderMode";
import { takeEditorReturnPath } from "@editor/services/workbenchSession";
import { EDITOR_BASENAME } from "@editor/routes/editorBasename";
import { stripBasePath } from "@editor/constants/app";

import { Icon } from "@editor/ui/Icon";
import { useMarkupRailEntries } from "@editor/components/viewer/markups/useMarkupRailEntries";
import {
  selectReaderNavTab,
  useReaderNav,
  type ReaderNavTab,
} from "@editor/utils/readerNavStore";
const SIZE = "1.125rem";

/** Entries come from the URL, not either app's context, so the rail survives a switch. */

export function QuickNavRailHost() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const host = useQuickNavHost();
  const readerNav = useReaderNav();
  const appMounted = Boolean(host?.appMounted);

  const path = stripBasePath(pathname);
  const inSettings = path.startsWith("/settings");
  // Settings is a page in its own right, so neither app is the current one while you are on it.
  const inEditor = !inSettings;

  // Only the app knows its own default state.
  const returnHome = () => {
    const reset = host?.actions.current?.goToDefaultState;
    if (reset) reset();
    else navigate(EDITOR_BASENAME);
  };

  // Guarded where the app supplies a guard, so leaving mid-edit still prompts.
  const guarded = (leave: () => void) => {
    const guard = host?.actions.current?.requestNavigation;
    if (guard) guard(leave);
    else leave();
  };

  const go = (to: string) => guarded(() => navigate(to));

  // Through the app where possible: its route only selects a tool on a fresh mount.
  const openTool = (toolId: ToolId, route: string) => {
    const select = host?.actions.current?.selectTool;
    if (select) select(toolId);
    else go(route);
  };

  // Reading is a surface of its own rather than a tool inside the editor, and it
  // leads the group because it is where most visits start.
  const reader: QuickNavEntry = {
    id: "reader",
    label: t("quickNav.reader", "Reader"),
    icon: <Icon name="reader-mode" size={SIZE} />,
    // Current means the surface you are on, not a switch left on: reader mode set
    // from the processor does not count until you are in the editor.
    current: inEditor && Boolean(host?.readerMode),
    // From the processor there is no editor to toggle - see pendingReaderMode.
    onClick: () => {
      const setMode = host?.actions.current?.setReaderMode;
      if (setMode) {
        setMode(!host?.readerMode);
        return;
      }
      requestReaderMode();
      go(EDITOR_BASENAME);
    },
  };

  const editor: QuickNavEntry = {
    id: "editor",
    label: t("quickNav.editor", "Editor"),
    icon: <Icon name="pencil" size={SIZE} />,
    // The library and reading are places of their own, not the editor with a
    // different centre.
    current:
      inEditor &&
      !host?.fileLibrary &&
      !host?.readerMode,
    onClick: () => {
      if (inEditor) {
        returnHome();
        return;
      }
      // Back to where you left the editor, not its front door.
      navigate(takeEditorReturnPath() ?? EDITOR_BASENAME);
    },
  };

  const surfaces: QuickNavEntry[] = [reader, editor];

  // The rail picks what the left panel shows, in the reader and the editor alike.
  const readerTab = (
    id: ReaderNavTab,
    label: string,
    icon: ReactNode,
  ): QuickNavEntry => ({
    id: `reader-nav-${id}`,
    label,
    icon,
    current: readerNav.open && readerNav.tab === id,
    onClick: () => selectReaderNavTab(id),
  });
  const markupEntries = useMarkupRailEntries();
  // Outside the editor (settings, processor) the panel entries stay on the rail;
  // picking one returns to the editor with that panel showing. Entries already
  // showing are not toggled off by the trip back.
  const fromAnywhere = (entry: QuickNavEntry): QuickNavEntry =>
    inEditor
      ? entry
      : {
          ...entry,
          current: false,
          pressed: undefined,
          onClick: () => {
            if (!entry.current && !entry.pressed) entry.onClick();
            go(takeEditorReturnPath() ?? EDITOR_BASENAME);
          },
        };
  const readerNavEntries: QuickNavEntry[] = [
    readerTab(
      "files",
      t("readerPanel.files", "Files"),
      <Icon name="folder-open" size={SIZE} />,
    ),
    readerTab(
      "bookmarks",
      t("readerPanel.bookmarks", "Bookmarks"),
      <Icon name="bookmark" size={SIZE} />,
    ),
    readerTab(
      "pages",
      t("readerPanel.pages", "Pages"),
      <Icon name="rows-2" size={SIZE} />,
    ),
    readerTab(
      "comments",
      t("readerPanel.comments", "Comments"),
      <Icon name="message-square" size={SIZE} />,
    ),
    readerTab(
      "attachments",
      t("readerPanel.attachments", "Attachments"),
      <Icon name="paperclip" size={SIZE} />,
    ),
    ...markupEntries,
  ].map(fromAnywhere);

  const within: QuickNavEntry[] = [
    ...readerNavEntries,
    {
      id: "sign",
      label: t("signMenu.title", "Sign"),
      icon: <Icon name="sign" size={SIZE} />,
      current: host?.activeTool === "sign",
      onClick: () => openTool("sign", "/sign"),
    },
  ];

  // Inside settings a section change is a tab switch (replace); from an app it
  // is a navigation that remembers where to return to.
  const openSettingsAt = (target: string) => {
    if (inSettings) {
      guarded(() => navigate(target, { replace: true }));
      return;
    }
    go(target);
  };

  // A route that isn't the app hides the bar - see useSuppressQuickNavRail.
  if (!appMounted || host?.chromeless) return null;

  return (
    <QuickNavRailContainer
      groups={[surfaces, within]}
      onOpenAccount={() => openSettingsAt("/settings")}
      // The avatar stands for the whole page, not just its own section.
      accountActive={inSettings}
    />
  );
}
