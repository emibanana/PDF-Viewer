import type { IconName } from "@editor/ui/Icon";
import { WorkbenchType } from "@editor/types/workbench";

/** Shared shape for the workbench bar's file-level global actions (print,
 *  save, close) so the mobile and desktop clusters stay in step. */
export interface WorkbenchBarActionsProps {
  currentView: WorkbenchType;
  /** Whether the view has a document for the file-level actions to act on: a custom
   *  view brings its own canvas, and the library lists files rather than opening one. */
  showsFileActions: boolean;
  /** No files to act on, or the bar is globally locked out. */
  actionsDisabled: boolean;
  /** A policy run is enforcing on a file the export would touch. */
  policyEnforcing: boolean;
  saveLabel: string;
  saveIconName: IconName;
  /** Changes not yet saved to where Save goes. */
  saveUnsaved?: boolean;
  /** The open editor holds edits not yet committed to the file. */
  saveUncommitted?: boolean;
  onPrint?: () => void;
  printDisabledReason?: string;
  onExport: () => void;
  /** A copy under a name and place the user picks; the open file keeps its home. */
  onSaveAs: () => void;
  onClose: () => void;
}
