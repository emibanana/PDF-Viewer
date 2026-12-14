import {
  startTransition,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { useToolWorkflow } from "@editor/contexts/ToolWorkflowContext";
import { Group } from "@mantine/core";
import { useSidebarContext } from "@editor/contexts/SidebarContext";
import { useDocumentMeta } from "@editor/hooks/useDocumentMeta";
import { useFileContext } from "@editor/contexts/file/fileHooks";
import {
  useNavigationState,
  useNavigationActions,
  useNavigationGuard,
} from "@editor/contexts/NavigationContext";
import { isApplyingRestoredView } from "@editor/services/workbenchSession";
import { useViewer } from "@editor/contexts/ViewerContext";
import { openReaderSearch } from "@editor/utils/readerNavStore";
import { isViewerJumpHeld } from "@editor/services/viewerJumpHold";
import { useLocation, useNavigate } from "react-router-dom";

import RightSidebar from "@editor/components/tools/RightSidebar";
import { ReaderSuperSearch } from "@editor/components/viewer/readerRail/ReaderSuperSearch";
import { useTitleBarStrip } from "@editor/contexts/TitleBarStripContext";
import {
  PersistentWorkbench,
  WorkbenchSlot,
} from "@editor/components/layout/PersistentWorkbench";
import { usePersistentWorkbenchHost } from "@editor/components/layout/usePersistentWorkbenchHost";
import FileSidebar from "@editor/components/shared/FileSidebar";
import { ReaderLeftPanel } from "@editor/components/viewer/readerPanel/ReaderLeftPanel";
import { getStartupNavigationAction } from "@editor/utils/homePageNavigation";
import { getDefaultWorkbench } from "@editor/types/workbench";
import { EDITOR_BASENAME } from "@editor/routes/editorBasename";
import { READER_PATH } from "@editor/routes/readerRoute";
import { PolicyAutoRunController } from "@editor/components/policies/PolicyAutoRunController";
import { usePoliciesEnabled } from "@editor/components/policies/usePoliciesEnabled";
import { QuickNavHostBridge } from "@editor/components/shared/quickNav/QuickNavHostBridge";
import { usePreferences } from "@editor/contexts/PreferencesContext";
import {
  consumeReaderModeFromPreference,
  consumeReaderModeRequest,
} from "@editor/utils/pendingReaderMode";
import { useProcessingFolderCreation } from "@editor/hooks/useProcessingFolderCreation";
import { consumeProcessingFolderCreationRequest } from "@editor/utils/pendingProcessingFolderCreation";

import "@editor/components/layout/WorkspaceFrame.css";
import "@editor/components/layout/sidePanels.css";

/**
 * The wings' slide is `--wings-ms` (dimensions.css). Read from the document so one
 * value drives both, with the literal as the fallback for a test environment that
 * loads no stylesheet, and a frame of headroom so the unmount never clips the
 * last frame of the animation.
 */
const WINGS_FALLBACK_MS = 220;
const WINGS_HEADROOM_MS = 60;

function wingsDurationMs(): number {
  if (typeof window === "undefined") return WINGS_FALLBACK_MS;
  const token = window
    .getComputedStyle(document.documentElement)
    .getPropertyValue("--wings-ms")
    .trim();
  const parsed = Number.parseFloat(token);
  if (!Number.isFinite(parsed) || parsed <= 0) return WINGS_FALLBACK_MS;
  return token.endsWith("ms") ? parsed : parsed * 1000;
}

export default function HomePage() {
  const { t } = useTranslation();
  const policiesEnabled = usePoliciesEnabled();
  const { sidebarRefs } = useSidebarContext();

  const { quickAccessRef } = sidebarRefs;

  const {
    selectedTool,
    selectedToolKey,
    handleToolSelect,
    handleBackToTools,
    readerMode,
    setReaderMode,
    customWorkbenchViews,
  } = useToolWorkflow();

  const navigate = useNavigate();
  // When a title-bar strip owns Super Search, suppress the reader-mode float so
  // only one SuperSearch instance is ever live.
  const strip = useTitleBarStrip();
  const processingFolderCreation = useProcessingFolderCreation();
  const workbenchHost = usePersistentWorkbenchHost();
  const location = useLocation();
  useEffect(() => {
    if (
      processingFolderCreation.open &&
      consumeProcessingFolderCreationRequest()
    ) {
      processingFolderCreation.open();
    }
  }, [location.key, processingFolderCreation.open]);

  const { activeFiles } = useFileContext();
  const navigationState = useNavigationState();
  const { requestNavigation } = useNavigationGuard();

  // From the processor's Reader entry. Ref-guarded: one-shot, and StrictMode double-invokes.
  const consumedReaderRequest = useRef(false);
  useEffect(() => {
    if (consumedReaderRequest.current) return;
    consumedReaderRequest.current = true;
    if (consumeReaderModeRequest()) setReaderMode(true);
  }, [setReaderMode]);
  const { actions } = useNavigationActions();

  // Find in document lives in the rail's Search tab, so the shortcut opens it
  // where the reader already is. e.code, for non-QWERTY
  // layouts. Ctrl+K belongs to ReaderSuperSearch, which floats the global
  // search over the page rather than leaving reading to reach it.
  useEffect(() => {
    if (!readerMode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const combo = (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey;
      if (!combo || e.code !== "KeyF") return;
      // Same carve-out the search itself makes: a dialog owns the keyboard.
      if ((e.target as HTMLElement | null)?.closest?.('[role="dialog"]'))
        return;
      e.preventDefault();
      openReaderSearch();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [readerMode]);

  const goToDefaultState = useCallback(() => {
    handleBackToTools();
    actions.setWorkbench(getDefaultWorkbench());
  }, [
    handleBackToTools,
    actions,
    activeFiles.length,
    navigationState.workbench,
    navigate,
  ]);

  const { preferences } = usePreferences();
  const goToStartupView = useCallback(() => {
    // The router transitions its updates; the tool reset must see the same destination.
    startTransition(() => {
      goToDefaultState();
      if (preferences.defaultStartupView === "read") {
        if (location.pathname !== READER_PATH) navigate(READER_PATH);
        setReaderMode(true);
      }
    });
  }, [
    goToDefaultState,
    preferences.defaultStartupView,
    location.pathname,
    navigate,
    setReaderMode,
    handleToolSelect,
  ]);

  // Path moved, so the path is the cause. The ref starts null so mount counts too:
  // that is what makes a reload land back in reading, and what takes you out of it
  // when the library moves the path to its own.
  const readerDerivedFromPath = useRef<string | null>(null);
  useEffect(() => {
    if (readerDerivedFromPath.current === location.pathname) return;
    const isMount = readerDerivedFromPath.current === null;
    readerDerivedFromPath.current = location.pathname;
    const onReadPath = location.pathname.startsWith(READER_PATH);
    // The startup-view preference can open reading before this page mounts (the
    // desktop shell holds the page back until its auth check settles). Reading is
    // then the cause and the path follows it, rather than the path closing it.
    if (
      isMount &&
      readerMode &&
      !onReadPath &&
      consumeReaderModeFromPreference()
    ) {
      navigate(READER_PATH, { replace: true });
      return;
    }
    if (onReadPath !== readerMode) setReaderMode(onReadPath);
  }, [location.pathname, readerMode, setReaderMode, navigate]);

  // The wings animate off their own edge, so the unmount waits out the leave rather
  // than happening with it. The rails' stylesheets take them out of flow while it
  // runs, so what is underneath is already in its reading position and nothing
  // reflows twice.
  const [wingsMounted, setWingsMounted] = useState(!readerMode);
  const [wingsPhase, setWingsPhase] = useState<"leaving" | "returning" | null>(
    null,
  );
  const readingRef = useRef(readerMode);
  useEffect(() => {
    if (readingRef.current === readerMode) return;
    readingRef.current = readerMode;
    const slide = wingsDurationMs() + WINGS_HEADROOM_MS;
    if (readerMode) {
      setWingsPhase("leaving");
      const gone = window.setTimeout(() => {
        setWingsPhase(null);
        setWingsMounted(false);
      }, slide);
      return () => window.clearTimeout(gone);
    }
    setWingsMounted(true);
    setWingsPhase("returning");
    const settled = window.setTimeout(() => setWingsPhase(null), slide);
    return () => window.clearTimeout(settled);
  }, [readerMode]);

  // Reading moved, so the path follows. Pushed, not replaced, so Back leaves it.
  const wasReadingRef = useRef(readerMode);
  useEffect(() => {
    if (readerMode === wasReadingRef.current) return;
    wasReadingRef.current = readerMode;
    const onReadPath = location.pathname.startsWith(READER_PATH);
    if (readerMode && !onReadPath) {
      navigate(READER_PATH, {
        replace: consumeReaderModeFromPreference(),
      });
    } else if (!readerMode && onReadPath) {
      navigate(EDITOR_BASENAME);
    }
  }, [readerMode, location.pathname, navigate]);

  const { setActiveFileIndex, setActiveFileId } = useViewer();
  const prevFileCountRef = useRef(activeFiles.length);

  // Startup/open transition behavior:
  // - opening 1+ files from empty -> viewer, on the first of them
  useEffect(() => {
    const prevCount = prevFileCountRef.current;
    const currentCount = activeFiles.length;

    const action = getStartupNavigationAction(
      prevCount,
      currentCount,
      selectedToolKey,
      navigationState.workbench,
    );

    // A session restore fills an empty workbench too, but it already knows which view the user
    // left - so it wins over this heuristic rather than being overwritten by it.
    if (
      action &&
      !isApplyingRestoredView() &&
      !(action.replacesViewedFile && isViewerJumpHeld())
    ) {
      const showNewFile = () => {
        actions.setWorkbench(action.workbench);
        if (typeof action.activeFileIndex === "number") {
          setActiveFileIndex(action.activeFileIndex);
        }
      };
      if (action.replacesViewedFile) {
        // Resolved now: a save made while the prompt is open reorders the workbench.
        const newestId =
          typeof action.activeFileIndex === "number"
            ? activeFiles[action.activeFileIndex]?.fileId
            : undefined;
        requestNavigation(() => {
          if (newestId) setActiveFileId(newestId);
          else showNewFile();
        });
      } else {
        showNewFile();
      }
    }

    prevFileCountRef.current = currentCount;
  }, [
    activeFiles,
    actions,
    setActiveFileIndex,
    setActiveFileId,
    requestNavigation,
    selectedToolKey,
    navigationState.workbench,
  ]);

  const hideToolPanel =
    customWorkbenchViews.find(
      (v) => v.workbenchId === navigationState.workbench,
    )?.hideToolPanel ?? false;

  const appName = "PDF Viewer";
  const defaultDescription = t(
    "app.description",
    "A free, private PDF editor you can run on any infrastructure.",
  );
  const metaTitle = selectedTool
    ? `${selectedTool.name} - ${appName}`
    : appName;
  const metaDescription = selectedTool?.description || defaultDescription;
  useDocumentMeta({
    title: metaTitle,
    description: metaDescription,
  });

  return (
    <div className="h-screen overflow-hidden">
      {processingFolderCreation.dialog}
      {policiesEnabled && <PolicyAutoRunController />}
      <QuickNavHostBridge
        requestNavigation={requestNavigation}
        readerMode={readerMode}
        onSetReaderMode={setReaderMode}
        onGoToDefaultState={goToDefaultState}
        onGoToStartupView={goToStartupView}
        onSelectTool={handleToolSelect}
        activeTool={selectedToolKey}
      />
      <Group
        align="flex-start"
        gap={0}
        wrap="nowrap"
        h="100%"
        className="flex-nowrap flex home-row"
        bg="var(--c-bg)"
        data-wings={wingsPhase ?? undefined}
        style={{ flexDirection: "row" }}
      >
        {/* Always there, reading or editing: recent files, the open file's folder and
                the bookmark/comment/attachment tabs. FileSidebar sits inside it as the
                recent list (it owns opening and dropping files). */}
        {
          <ReaderLeftPanel
            recent={<FileSidebar ref={quickAccessRef} compact maxFiles={10} />}
          />
        }
        <WorkbenchSlot host={workbenchHost} style={{ display: "contents" }} />
        {/* The reader's rail takes the slot the tool panel holds otherwise: the
                panel's controls are the editor's, and reading wants the viewer's.
                Both render together only while the panel is on its way out. */}
        {wingsMounted && !hideToolPanel && <RightSidebar />}
        {readerMode && !strip.enabled && <ReaderSuperSearch />}
      </Group>
      <PersistentWorkbench host={workbenchHost} />
    </div>
  );
}
