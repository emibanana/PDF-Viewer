import { useRef, useEffect } from "react";
import { flushSync } from "react-dom";
import { useNavigationGuard } from "@editor/contexts/NavigationContext";
import { UnsavedChangesDialog } from "@editor/components/shared/UnsavedChangesDialog";

/**
 * Leaving a tool or view never asks about the file: an editor that can commit
 * its edits (annotations, page edits, form values) does so silently and the
 * file stays unsaved until the user saves it. Only an editor with nothing to
 * commit into the file, the PDF text editor, still asks before dropping edits.
 */
const NavigationWarningModal = () => {
  const {
    showNavigationWarning,
    hasUnsavedChanges,
    pendingNavigation,
    cancelNavigation,
    setHasUnsavedChanges,
    navigationWarningHandlersRef,
  } = useNavigationGuard();

  const savingRef = useRef(false);

  // Store pendingNavigation in a ref so async handlers always have the latest,
  // not a stale closure captured before an await.
  const pendingNavigationRef = useRef(pendingNavigation);
  useEffect(() => {
    pendingNavigationRef.current = pendingNavigation;
  }, [pendingNavigation]);

  const handlers = navigationWarningHandlersRef.current;
  const commitsItself = !!handlers?.onApplyAndContinue;
  const commitRunning = useRef(false);
  useEffect(() => {
    if (
      !showNavigationWarning ||
      !hasUnsavedChanges ||
      !pendingNavigation ||
      !commitsItself ||
      commitRunning.current
    ) {
      return;
    }
    commitRunning.current = true;
    void (async () => {
      try {
        await navigationWarningHandlersRef.current?.onApplyAndContinue?.();
        finishAndNavigate();
      } catch (error) {
        console.error("Failed to commit edits before navigating:", error);
        cancelNavigation();
      } finally {
        commitRunning.current = false;
      }
    })();
    // finishAndNavigate reads the latest pending navigation through a ref.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [
    showNavigationWarning,
    hasUnsavedChanges,
    pendingNavigation,
    commitsItself,
  ]);

  const handleKeepWorking = () => {
    if (savingRef.current) return;
    cancelNavigation();
  };

  const finishAndNavigate = () => {
    const nav = pendingNavigationRef.current;
    // Compound navigation can invoke more guards; they must see the resolved edits.
    flushSync(() => {
      setHasUnsavedChanges(false);
      cancelNavigation();
    });
    if (nav) {
      nav();
    }
  };

  const handleDiscardChanges = async () => {
    if (savingRef.current) return;
    const handlers = navigationWarningHandlersRef.current;
    if (handlers?.onDiscardAndContinue) {
      await handlers.onDiscardAndContinue();
    }
    finishAndNavigate();
  };

  const handleExportAndContinue = async () => {
    const handlers = navigationWarningHandlersRef.current;
    if (handlers?.onExportAndContinue) {
      await handlers.onExportAndContinue();
    }
    finishAndNavigate();
  };

  const hasExport = !!handlers?.onExportAndContinue;

  if (!hasUnsavedChanges || !pendingNavigation || commitsItself) {
    return null;
  }

  return (
    <UnsavedChangesDialog
      opened={showNavigationWarning}
      onKeepWorking={handleKeepWorking}
      onDiscard={handleDiscardChanges}
      onExport={hasExport ? handleExportAndContinue : undefined}
    />
  );
};

export default NavigationWarningModal;
