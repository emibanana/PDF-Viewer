import React from "react";
import { useTranslation } from "react-i18next";
import { Icon } from "@editor/ui/Icon";
import { ActionIcon } from "@editor/ui/ActionIcon";
import {
  PolicyEnforcingTooltip,
  renderWithTooltip,
} from "@editor/components/shared/workbenchBar/workbenchBarTooltip";
import { WorkbenchBarActionsProps } from "@editor/components/shared/workbenchBar/types";

interface WorkbenchBarDesktopActionsProps extends WorkbenchBarActionsProps {
  /** Percentage through the enforcing policy run, when it reports steps. */
  enforcingProgress?: number;
}

/**
 * Desktop version of the workbench bar's global actions: print, Save and
 * Save as sit as icons, with close split off behind a separator.
 */
export default function WorkbenchBarDesktopActions({
  currentView,
  showsFileActions,
  actionsDisabled,
  policyEnforcing,
  saveLabel,
  saveIconName,
  saveUnsaved,
  saveUncommitted,
  onPrint,
  printDisabledReason,
  onExport,
  onSaveAs,
  onClose,
  enforcingProgress,
}: WorkbenchBarDesktopActionsProps) {
  const { t } = useTranslation();
  const exportDisabled = actionsDisabled || policyEnforcing;
  const saveAsLabel = t("saveAs", "Save as");
  const closeLabel =
    currentView === "pageEditor"
      ? t("workbenchBar.closeAll", "Close All")
      : t("workbenchBar.closePdf", "Close PDF");

  // Policy enforcement replaces the plain label with a "why is this blocked" card.
  const tooltipFor = (label: string): React.ReactNode =>
    policyEnforcing ? (
      <PolicyEnforcingTooltip action={label} progress={enforcingProgress} />
    ) : (
      label
    );

  return (
    <>
      {currentView === "viewer" &&
        renderWithTooltip(
          <ActionIcon
            variant="tertiary"
            hover={false}
            className="workbench-bar-action-icon"
            onClick={onPrint}
            disabled={exportDisabled || !onPrint}
            aria-label={t("workbenchBar.print", "Print PDF")}
          >
            <Icon name="printer" />
          </ActionIcon>,
          tooltipFor(
            printDisabledReason ?? t("workbenchBar.print", "Print PDF"),
          ),
        )}

      {/* Saving, and closing what was saved: only where a document is open. */}
      {showsFileActions && (
        <>
          {renderWithTooltip(
            <ActionIcon
              variant="tertiary"
              hover={false}
              className="workbench-bar-action-icon"
              onClick={() => onExport()}
              disabled={exportDisabled}
              aria-label={saveLabel}
              data-uncommitted={saveUncommitted || undefined}
            >
              <span className="workbench-bar-unsaved-anchor">
                <Icon name={saveIconName} />
                {saveUnsaved && <span className="workbench-bar-unsaved-dot" />}
              </span>
            </ActionIcon>,
            tooltipFor(saveLabel),
          )}
          {renderWithTooltip(
            <ActionIcon
              variant="tertiary"
              hover={false}
              className="workbench-bar-action-icon"
              onClick={() => onSaveAs()}
              disabled={exportDisabled}
              aria-label={saveAsLabel}
            >
              <Icon name="save-pen" />
            </ActionIcon>,
            tooltipFor(saveAsLabel),
          )}
        </>
      )}

      {/* Separator: export group | close */}
      {showsFileActions && (
        <div className="workbench-bar-divider workbench-bar-globals-sep" />
      )}

      {/* Close (context-aware: close all / close viewer file / close page editor) */}
      {showsFileActions &&
        renderWithTooltip(
          <ActionIcon
            variant="tertiary"
            hover={false}
            className="workbench-bar-action-icon"
            onClick={onClose}
            disabled={actionsDisabled}
            aria-label={closeLabel}
          >
            <Icon name="x" />
          </ActionIcon>,
          closeLabel,
        )}
    </>
  );
}
