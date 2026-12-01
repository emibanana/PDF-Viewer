import { useWorkbenchSave } from "@editor/hooks/useWorkbenchSave";
import { useCtrlSSave } from "@editor/hooks/useCtrlSSave";
import { usePolicyFileBadges } from "@editor/hooks/usePolicyFileBadges";

/**
 * Ctrl+S and Ctrl+Shift+S for the whole workbench. Mounted by the workbench itself rather
 * than its top bar, which reading mode hides.
 */
export function useWorkbenchSaveShortcuts() {
  const workbenchSave = useWorkbenchSave();
  const policyFileBadges = usePolicyFileBadges();
  const policyEnforcing = workbenchSave.targetIds.some((id) =>
    (policyFileBadges.get(id) ?? []).some((p) => p.enforcing),
  );
  useCtrlSSave(workbenchSave.save, !policyEnforcing, workbenchSave.saveCopy);
}
