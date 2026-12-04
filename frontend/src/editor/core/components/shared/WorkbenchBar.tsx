import { usePdfAccess } from "@editor/hooks/usePdfAccess";
import { pdfAllows } from "@editor/services/pdfPermissions";

import { PdfPermissionFlag } from "@embedpdf/models";
import React, {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { ActionIcon } from "@editor/ui/ActionIcon";
import { useTranslation } from "react-i18next";
import { useWorkbenchBar } from "@editor/contexts/WorkbenchBarContext";
import { useAllFiles, useFileActions } from "@editor/contexts/FileContext";
import { useToolWorkflow } from "@editor/contexts/ToolWorkflowContext";
import { ViewerContext, useViewer } from "@editor/contexts/ViewerContext";
import { WorkbenchType, isBaseWorkbench } from "@editor/types/workbench";
import SuperSearch from "@editor/components/shared/superSearch/SuperSearch";
import { useEditorSearchScopes } from "@editor/hooks/useSuperSearch";
import { useTitleBarStrip } from "@editor/contexts/TitleBarStripContext";
import ViewerShareButton from "@editor/components/viewer/ViewerShareButton";
import { useSharingEnabled } from "@editor/hooks/useSharingEnabled";
import { usePolicyFileBadges } from "@editor/hooks/usePolicyFileBadges";
import {
  POLICY_IN_FLIGHT_STATUSES,
  usePolicyRuns,
} from "@editor/components/policies/policyRunStore";
import {
  WorkbenchBarButtonConfig,
  WorkbenchBarRenderContext,
  WorkbenchBarSection,
} from "@editor/types/workbenchBar";
import WorkbenchBarDesktopActions from "@editor/components/shared/workbenchBar/WorkbenchBarDesktopActions";
import WorkbenchBarMobileActions from "@editor/components/shared/workbenchBar/WorkbenchBarMobileActions";
import WorkbenchBarToolbarHandle from "@editor/components/shared/workbenchBar/WorkbenchBarToolbarHandle";
import OverflowToolbar, {
  type OverflowItem,
} from "@editor/components/shared/workbenchBar/OverflowToolbar";
import { renderWithTooltip } from "@editor/components/shared/workbenchBar/workbenchBarTooltip";
import { WorkbenchBarActionsProps } from "@editor/components/shared/workbenchBar/types";
import { useIsMobile, useIsPhone } from "@editor/hooks/useIsMobile";
import "@editor/components/shared/WorkbenchBar.css";
import { NotificationBell } from "@editor/components/notifications/NotificationBell";
import { useWorkbenchSave } from "@editor/hooks/useWorkbenchSave";
import { useSaveButton } from "@editor/components/shared/workbenchBar/useSaveButton";
import { useCloseViewerDocument } from "@editor/components/viewer/useCloseViewerDocument";

const SECTION_ORDER: WorkbenchBarSection[] = ["top", "middle", "bottom"];

/** The narrowest the search may get before the tool icons give way to it. */
const MIN_SEARCH_SINGLE_ROW = 176;
/** Room kept for the "…" button that holds the folded tool icons. */
const OVERFLOW_TRIGGER_RESERVE = 32;
/** Below this bar width the file actions fold into one menu, like a phone's. */
const COMPACT_GLOBALS_WIDTH = 520;

interface WorkbenchBarProps {
  currentView: WorkbenchType;
}

export default function WorkbenchBar({ currentView }: WorkbenchBarProps) {
  const { t } = useTranslation();
  const strip = useTitleBarStrip();
  const searchScopes = useEditorSearchScopes();
  const { buttons, actions, allButtonsDisabled, viewFileActions } =
    useWorkbenchBar();
  const { toolPanelMode, leftPanelView } = useToolWorkflow();
  const isCustomView = !isBaseWorkbench(currentView);

  const disableForFullscreen =
    toolPanelMode === "fullscreen" && leftPanelView === "toolPicker";
  const { sharingEnabled } = useSharingEnabled();
  const viewerContext = React.useContext(ViewerContext);
  const isMobile = useIsMobile();
  // Below this width the rail, and the bell it carries, is hidden.
  const isPhone = useIsPhone();
  const [mobileToolsExpanded, setMobileToolsExpanded] = useState(false);
  const [compactGlobals, setCompactGlobals] = useState(false);

  const { actions: fileActions } = useFileActions();
  const { files: activeFiles } = useAllFiles();
  const { activeFileId } = useViewer();
  const policyFileBadges = usePolicyFileBadges();
  const workbenchSave = useWorkbenchSave();
  // Block print/export while any file the export would touch is under active
  // policy enforcement.
  const enforcingFileId = workbenchSave.targetIds.find((id) =>
    (policyFileBadges.get(id) ?? []).some((p) => p.enforcing),
  );
  const policyEnforcing = enforcingFileId != null;
  const policyRuns = usePolicyRuns();
  const enforcingRun = policyEnforcing
    ? policyRuns.find(
        (r) =>
          r.fileId === enforcingFileId &&
          (POLICY_IN_FLIGHT_STATUSES as readonly string[]).includes(r.status),
      )
    : undefined;
  const enforcingProgress =
    enforcingRun?.currentStep != null && enforcingRun.stepCount
      ? Math.round((enforcingRun.currentStep / enforcingRun.stepCount) * 100)
      : undefined;
  const totalItems = activeFiles.length;
  // The tool icons share the top row with the search and the file actions. A
  // title-bar strip or a narrow window keeps the separate tool row.
  const singleRow = !isMobile && !strip.enabled;

  // Registered into the bar's own row rather than the tool row below it. Already
  // sorted by order when registered.
  const barRowButtons = useMemo(
    () =>
      buttons.filter((btn) => btn.section === "bar" && (btn.visible ?? true)),
    [buttons],
  );

  // Beside the view switcher rather than among the actions: what the view is showing
  // reads as part of the view, not as something to do to it.
  const barLeadButtons = useMemo(
    () =>
      buttons.filter(
        (btn) => btn.section === "bar-lead" && (btn.visible ?? true),
      ),
    [buttons],
  );

  // Pinned to the tool row's edges, clear of the centred lanes.
  const rowStartButtons = useMemo(
    () =>
      buttons.filter(
        (btn) => btn.section === "row-start" && (btn.visible ?? true),
      ),
    [buttons],
  );
  const rowEndButtons = useMemo(
    () =>
      buttons.filter(
        (btn) => btn.section === "row-end" && (btn.visible ?? true),
      ),
    [buttons],
  );

  const sectionsWithButtons = useMemo(() => {
    return SECTION_ORDER.map((section) => {
      const sectionButtons = buttons.filter(
        (btn) => (btn.section ?? "top") === section && (btn.visible ?? true),
      );
      return { section, buttons: sectionButtons };
    }).filter((entry) => entry.buttons.length > 0);
  }, [buttons]);

  const saveButton = useSaveButton({
    saver: workbenchSave.saver,
    targets: workbenchSave.targetStubs,
  });

  const printAccess = usePdfAccess(activeFileId);
  const canPrint =
    pdfAllows(printAccess, PdfPermissionFlag.Print) &&
    pdfAllows(printAccess, PdfPermissionFlag.PrintHighQuality);
  const printDisabledReason =
    printAccess?.encrypted && !canPrint
      ? pdfAllows(printAccess, PdfPermissionFlag.Print)
        ? t(
            "encryptedPdfUnlock.lowQualityPrintUnsupported",
            "This PDF allows low-quality printing only, which this viewer does not support.",
          )
        : t(
            "encryptedPdfUnlock.printRestricted",
            "Printing is restricted. Verify permissions in Manage protection.",
          )
      : undefined;
  const handlePrint = useCallback(() => {
    viewerContext?.printActions?.print?.();
  }, [viewerContext]);

  const closeViewerDocument = useCloseViewerDocument();
  const handleClose = useCallback(async () => {
    if (viewFileActions?.onClose) {
      viewFileActions.onClose();
    } else if (currentView === "pageEditor") {
      await fileActions.clearAllFiles();
    } else if (currentView === "viewer") {
      await closeViewerDocument();
    }
  }, [currentView, viewFileActions, fileActions, closeViewerDocument]);

  const actionsDisabled =
    totalItems === 0 || allButtonsDisabled || disableForFullscreen;

  // Shared by the mobile overflow menu and the desktop icon cluster so the two
  // stay in step; each renders the same actions in its own shape.
  const globalActionProps: WorkbenchBarActionsProps = {
    currentView,
    // Save, Save As and Close act on an open document. The library has none: it
    // lists files, and opening one is what the other views are for.
    showsFileActions: !isCustomView,
    actionsDisabled,
    policyEnforcing,
    saveLabel: saveButton.label ?? t("save", "Save"),
    saveIconName: saveButton.icon ?? "save",
    saveUnsaved: saveButton.unsaved,
    onPrint: canPrint ? handlePrint : undefined,
    printDisabledReason,
    onExport: () => void workbenchSave.save(),
    onSaveAs: () => void workbenchSave.saveCopy(),
    onClose: handleClose,
  };

  const toggleMobileTools = useCallback(
    () => setMobileToolsExpanded((v) => !v),
    [],
  );

  const renderButton = useCallback(
    (btn: WorkbenchBarButtonConfig) => {
      const action = actions[btn.id];
      const disabled = Boolean(
        btn.disabled || allButtonsDisabled || disableForFullscreen,
      );
      const isActive = Boolean(btn.active);

      const triggerAction = () => {
        if (!disabled) action?.();
      };

      if (btn.render) {
        const context: WorkbenchBarRenderContext = {
          id: btn.id,
          disabled,
          allButtonsDisabled,
          action,
          triggerAction,
          active: isActive,
        };
        return btn.render(context) ?? null;
      }

      if (!btn.icon) return null;

      const ariaLabel =
        btn.ariaLabel ||
        (typeof btn.tooltip === "string" ? btn.tooltip : btn.id);
      const buttonNode = (
        <ActionIcon
          variant={isActive ? "primary" : "quiet"}
          className="workbench-bar-action-icon"
          onClick={triggerAction}
          disabled={disabled}
          aria-label={ariaLabel}
          aria-pressed={isActive ? true : undefined}
          hover={isActive ? true : false}
        >
          {btn.icon}
        </ActionIcon>
      );
      return renderWithTooltip(buttonNode, btn.tooltip);
    },
    [actions, allButtonsDisabled, disableForFullscreen],
  );

  // Reflow the top row by content width: when the views + globals leave too
  // little room for a usable search, bump the search to its own row
  const barRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    // The strip lays its single row out itself; search isn't in the inline bar
    // to measure, so there's nothing to reflow.
    if (strip.enabled) return;
    const bar = barRef.current;
    if (!bar) return;
    const MIN_SEARCH_WIDTH = 320;
    const measure = () => {
      const viewsEl = bar.querySelector<HTMLElement>(".workbench-bar-views");
      const globalsEl = bar.querySelector<HTMLElement>(
        ".workbench-bar-globals",
      );
      const viewsWidth = viewsEl?.offsetWidth ?? 0;
      const globalsWidth = globalsEl?.offsetWidth ?? 0;
      const singleRowBar = bar.dataset.singleRow === "true";
      // clientWidth minus the side clusters, the bar's 16px h-padding and
      // the column gaps flanking the search. The tool icons share a single row
      // but fold into their "…" menu, so only that trigger is reserved for them.
      const reserved = singleRowBar ? OVERFLOW_TRIGGER_RESERVE : 0;
      const available =
        bar.clientWidth - viewsWidth - globalsWidth - reserved - 16 - 16;
      const wrapped =
        available < (singleRowBar ? MIN_SEARCH_SINGLE_ROW : MIN_SEARCH_WIDTH);
      const compact = bar.clientWidth < COMPACT_GLOBALS_WIDTH;
      setCompactGlobals((prev) => (prev === compact ? prev : compact));
      bar.dataset.wrapped = String(wrapped);
      // Centre the search on the bar rather than its slot — clamped to the
      // slot's spare width, because the shift is a transform (no layout) and
      // an unclamped value would paint the pill over the adjacent cluster.
      const slotEl = bar.querySelector<HTMLElement>(".workbench-bar-search");
      const pillEl = slotEl?.querySelector<HTMLElement>(".super-search");
      const slack = Math.max(
        0,
        ((slotEl?.offsetWidth ?? 0) - (pillEl?.offsetWidth ?? 0)) / 2,
      );
      const centred = (globalsWidth - viewsWidth) / 2;
      const offset = Math.min(slack, Math.max(-slack, centred));
      bar.style.setProperty(
        "--workbench-bar-search-offset",
        wrapped ? "0px" : `${offset}px`,
      );
    };
    const ro = new ResizeObserver(measure);
    ro.observe(bar);
    const viewsEl = bar.querySelector<HTMLElement>(".workbench-bar-views");
    const globalsEl = bar.querySelector<HTMLElement>(".workbench-bar-globals");
    if (viewsEl) ro.observe(viewsEl);
    if (globalsEl) ro.observe(globalsEl);
    measure();
    return () => ro.disconnect();
  }, [strip.enabled, singleRow]);

  // Left: the controls that sit beside the document, ahead of the search.
  const viewsCluster = (
    <div className="workbench-bar-views">
      {barLeadButtons.map((btn) => {
        const content = renderButton(btn);
        if (!content) return null;
        return (
          <div className="workbench-bar-lead" key={btn.id}>
            {content}
          </div>
        );
      })}
    </div>
  );

  // Global super search - always present, even on the homepage.
  const searchCluster = (
    <div className="workbench-bar-search">
      <SuperSearch scopes={searchScopes} />
    </div>
  );

  const renderRowButton = (btn: WorkbenchBarButtonConfig) => {
    const content = renderButton(btn);
    if (!content) return null;
    return (
      <div key={btn.id} className="workbench-bar-action-wrapper">
        {content}
      </div>
    );
  };

  // The edge groups and the centred lanes. A desktop row holds them in one
  // element its layout can rearrange; a phone's row scrolls them as one strip.
  const lanes = (
    <>
      {!isMobile && (
        <div className="workbench-bar-row-start">
          {rowStartButtons.map(renderRowButton)}
        </div>
      )}
      <div className="workbench-bar-center-scroll">
        {/* A phone's row scrolls, so its edge controls scroll with it. */}
        {isMobile && rowStartButtons.map(renderRowButton)}
        {sectionsWithButtons.map(
          ({ section, buttons: sectionButtons }, idx) => (
            <React.Fragment key={section}>
              {idx > 0 && <div className="workbench-bar-divider" />}
              {sectionButtons.map(renderRowButton)}
            </React.Fragment>
          ),
        )}
        {isMobile && rowEndButtons.map(renderRowButton)}
      </div>
      {!isMobile && !singleRow && (
        <div className="workbench-bar-row-end">
          {rowEndButtons.map(renderRowButton)}
        </div>
      )}
    </>
  );

  // One flat, ordered list for the single row's overflow menu: the same controls
  // as the lanes, with the section breaks as dividers.
  const overflowItems = useMemo<OverflowItem[]>(() => {
    if (!singleRow) return [];
    const toItem = (btn: WorkbenchBarButtonConfig): OverflowItem[] => {
      const node = renderButton(btn);
      return node ? [{ id: btn.id, node, active: Boolean(btn.active) }] : [];
    };
    const out: OverflowItem[] = rowStartButtons.flatMap(toItem);
    sectionsWithButtons.forEach(({ section, buttons: sectionButtons }) => {
      out.push({ id: `divider-${section}`, divider: true });
      out.push(...sectionButtons.flatMap(toItem));
    });
    return out;
  }, [singleRow, renderButton, rowStartButtons, sectionsWithButtons]);

  // Tool buttons - second row, only rendered when buttons exist.
  const hasToolButtons =
    sectionsWithButtons.length > 0 || rowStartButtons.length > 0;
  const toolRow = singleRow ? (
    hasToolButtons ? (
      <OverflowToolbar className="workbench-bar-center" items={overflowItems} />
    ) : null
  ) : sectionsWithButtons.length > 0 ||
    rowStartButtons.length > 0 ||
    rowEndButtons.length > 0 ? (
    <div
      className={`workbench-bar-center${isMobile && mobileToolsExpanded ? " workbench-bar-center--expanded" : ""}`}
    >
      {isMobile ? lanes : <div className="workbench-bar-lanes">{lanes}</div>}
      <WorkbenchBarToolbarHandle
        isMobile={isMobile}
        expanded={mobileToolsExpanded}
        onToggleExpanded={toggleMobileTools}
      />
    </div>
  ) : null;

  // Right: global buttons - export group left, close anchored right.
  const globalsCluster = (
    <div className="workbench-bar-globals">
      {/* A view's own controls, ahead of the globals every view shares. */}
      {barRowButtons.map((btn) => {
        const content = renderButton(btn);
        if (!content) return null;
        return (
          <div key={btn.id} className="workbench-bar-action-wrapper">
            {content}
          </div>
        );
      })}
      {barRowButtons.length > 0 && (
        <div className="workbench-bar-divider workbench-bar-globals-sep" />
      )}
      {/* Share (viewer only; opens the same modal as My Files "Manage sharing") */}
      {currentView === "viewer" && sharingEnabled && (
        <ViewerShareButton disabled={actionsDisabled} />
      )}

      {isMobile || compactGlobals ? (
        <WorkbenchBarMobileActions {...globalActionProps} />
      ) : (
        <WorkbenchBarDesktopActions
          {...globalActionProps}
          enforcingProgress={enforcingProgress}
        />
      )}
      {/* The document menu closes the row. */}
      {singleRow && rowEndButtons.length > 0 && (
        <div className="workbench-bar-row-end">
          {rowEndButtons.map(renderRowButton)}
        </div>
      )}
      {isPhone && (
        <>
          {/* Last in the globals, so it is the rightmost control. */}
          <div className="workbench-bar-divider workbench-bar-globals-sep" />
          <NotificationBell />
        </>
      )}
    </div>
  );

  // With a title-bar strip, the top row lives in it: portal the view switcher and
  // globals into its slots, keep the tool row inline, and leave search to the
  // strip (which owns the single SuperSearch instance).
  if (strip.enabled) {
    return (
      <>
        {strip.viewsSlot && createPortal(viewsCluster, strip.viewsSlot)}
        {strip.globalsSlot && createPortal(globalsCluster, strip.globalsSlot)}
        {toolRow && (
          <div
            ref={barRef}
            className="workbench-bar"
            data-wrapped="false"
            data-portaled="true"
          >
            {toolRow}
          </div>
        )}
      </>
    );
  }

  return (
    <div
      ref={barRef}
      className="workbench-bar"
      data-wrapped="false"
      data-single-row={singleRow ? "true" : undefined}
      data-tour="workbench-bar"
    >
      {viewsCluster}
      {searchCluster}
      {toolRow}
      {globalsCluster}
    </div>
  );
}
