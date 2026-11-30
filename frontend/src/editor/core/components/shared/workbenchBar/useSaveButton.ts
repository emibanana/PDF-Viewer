import { useTranslation } from "react-i18next";
import type { IconName } from "@editor/ui/Icon";
import type { SaveStoredFile } from "@editor/hooks/useSaveStoredFile";
import {
  saveTargetLabel,
  sharedSaveTarget,
} from "@editor/services/saveTargets";
import type { StirlingFileStub } from "@editor/types/fileContext";

export interface SaveButton {
  /** Replaces the plain Save label when a target handles the files. */
  label?: string;
  icon?: IconName;
  unsaved: boolean;
}

interface Options {
  saver: SaveStoredFile;
  targets: StirlingFileStub[];
}

/** What the toolbar's Save is called and shows for these files. */
export function useSaveButton({ saver, targets }: Options): SaveButton {
  const { t } = useTranslation();
  const unsaved = targets.some(saver.isUnsaved);
  const shared = sharedSaveTarget(targets, saver.targetFor);
  const label = shared
    ? saveTargetLabel(shared, targets)
    : targets.some((stub) => saver.targetFor(stub))
      ? t("saveFile.toolbar.mixed", "Save all")
      : undefined;
  const icon = shared?.icon;

  return { label, icon, unsaved };
}
