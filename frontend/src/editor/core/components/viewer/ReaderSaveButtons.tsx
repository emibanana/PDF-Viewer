import { useTranslation } from "react-i18next";
import { ActionIcon } from "@editor/ui/ActionIcon";
import { Icon } from "@editor/ui/Icon";
import { Tooltip } from "@editor/components/shared/Tooltip";
import { useWorkbenchSave } from "@editor/hooks/useWorkbenchSave";
import { useSaveButton } from "@editor/components/shared/workbenchBar/useSaveButton";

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
  const saveButton = useSaveButton({
    saver: workbenchSave.saver,
    targets: workbenchSave.targetStubs,
  });
  const saveLabel = saveButton.label ?? t("save", "Save");
  const saveAsLabel = t("saveAs", "Save as");
  const off = disabled || workbenchSave.targetStubs.length === 0;

  return (
    <>
      <Tooltip content={`${saveLabel} (Ctrl+S)`} position="top" arrow>
        <ActionIcon
          variant="tertiary"
          size={size}
          onClick={() => void workbenchSave.save()}
          disabled={off}
          aria-label={saveLabel}
          data-testid="reader-save"
        >
          <span className="workbench-bar-unsaved-anchor">
            <Icon name={saveButton.icon ?? "save"} size={18} />
            {saveButton.unsaved && (
              <span className="workbench-bar-unsaved-dot" />
            )}
          </span>
        </ActionIcon>
      </Tooltip>
      <Tooltip content={`${saveAsLabel} (Ctrl+Shift+S)`} position="top" arrow>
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
