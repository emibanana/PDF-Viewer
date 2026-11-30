import type { StepType } from "@reactour/tour";
import type { TFunction } from "i18next";
import {
  besideCentered,
  waitForElement,
  waitForHighlightable,
} from "@editor/components/onboarding/tourUtils";

export enum WhatsNewTourStep {
  QUICK_ACCESS,
  LEFT_PANEL,
  FILE_UPLOAD,
  WRAP_UP,
}

interface WhatsNewStepActions {
  saveWorkbenchState: () => void;
  closeFilesModal: () => void;
  backToAllTools: () => void;
  openFilesModal: () => void;
  loadSampleFile: () => Promise<void> | void;
  switchToViewer: () => void;
}

interface CreateWhatsNewStepsConfigArgs {
  t: TFunction;
  actions: WhatsNewStepActions;
}

export function createWhatsNewStepsConfig({
  t,
  actions,
}: CreateWhatsNewStepsConfigArgs): Record<WhatsNewTourStep, StepType> {
  const {
    saveWorkbenchState,
    closeFilesModal,
    backToAllTools,
    openFilesModal,
    loadSampleFile,
    switchToViewer,
  } = actions;

  return {
    [WhatsNewTourStep.QUICK_ACCESS]: {
      selector: '[data-tour="quick-access-bar"]',
      content: t(
        "onboarding.whatsNew.quickAccess",
        "Start at the <strong>Quick Access</strong> rail to jump between Reader, Automate, your files, and all the tours.",
      ),
      position: besideCentered,
      padding: 0,
      action: () => {
        saveWorkbenchState();
        closeFilesModal();
        backToAllTools();
      },
    },
    [WhatsNewTourStep.LEFT_PANEL]: {
      selector: '[data-tour="tool-panel"]',
      content: t(
        "onboarding.whatsNew.leftPanel",
        "The left <strong>Tools</strong> panel lists everything you can do. Browse categories or search to find a tool quickly.",
      ),
      position: besideCentered,
      padding: 0,
    },
    [WhatsNewTourStep.FILE_UPLOAD]: {
      selector: '[data-tour="files-button"]',
      content: t(
        "onboarding.whatsNew.fileUpload",
        "Use the <strong>Files</strong> button to upload or pick a recent PDF. We will load a sample so you can see the workspace.",
      ),
      position: "right",
      padding: 4,
      actionAfter: async () => {
        openFilesModal();
        await waitForElement('[data-tour="file-sources"]', 5000);
        await Promise.resolve(loadSampleFile());
        closeFilesModal();
        switchToViewer();
        await waitForElement('[data-tour="workbench"]', 7000);
        await waitForHighlightable('[data-tour="workbench"]', 7000);
      },
    },
    [WhatsNewTourStep.WRAP_UP]: {
      selector: '[data-tour="help-button"]',
      content: t(
        "onboarding.whatsNew.wrapUp",
        "That is what is new in V2. Open the <strong>Tours</strong> menu anytime to replay this, the Tools tour, or the Admin tour.",
      ),
      position: "right",
      padding: 4,
    },
  };
}
