import { useTranslation } from "react-i18next";
import { isMacLike, modShortcut } from "@editor/utils/hotkeys";
import { ActionIcon } from "@editor/ui/ActionIcon";
import { Icon } from "@editor/ui/Icon";
import { Tooltip } from "@editor/components/shared/Tooltip";
import { useWorkbenchSave } from "@editor/hooks/useWorkbenchSave";

/**
 * Save and Save as for reading mode, which hides the top bar that normally
 * carries them. Same actions and unsaved dot as the bar's.
 */
export function ReaderSaveButtons({
  size,
  disabled,
}: {
  size: "sm" | "lg";
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const workbenchSave = useWorkbenchSave();
  const unsaved = workbenchSave.targetStubs.some(
    workbenchSave.saver.isUnsaved,
  );
  const saveLabel = t("save", "Save");
  const saveAsLabel = t("saveAs", "Save as");
  const off = disabled || workbenchSave.targetStubs.length === 0;

  return (
    <>
      <Tooltip content={`${saveLabel} (${modShortcut("S")})`} position="top" arrow>
        <ActionIcon
          variant="tertiary"
          size={size}
          onClick={() => void workbenchSave.save()}
          disabled={off}
          aria-label={saveLabel}
          data-testid="reader-save"
        >
          <span className="workbench-bar-unsaved-anchor">
            <Icon name="save" size={18} />
            {unsaved && (
              <span className="workbench-bar-unsaved-dot" />
            )}
          </span>
        </ActionIcon>
      </Tooltip>
      <Tooltip content={`${saveAsLabel} (${isMacLike() ? "⇧⌘S" : "Ctrl+Shift+S"})`} position="top" arrow>
        <ActionIcon
          variant="tertiary"
          size={size}
          onClick={() => void workbenchSave.saveCopy()}
          disabled={off}
          aria-label={saveAsLabel}
          data-testid="reader-save-as"
        >
          <Icon name="save-pen" size={18} />
        </ActionIcon>
      </Tooltip>
    </>
  );
}
