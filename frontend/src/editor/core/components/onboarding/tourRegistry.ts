import type { StepType } from "@reactour/tour";
import type { TFunction } from "i18next";
import type { useTourOrchestration } from "@editor/contexts/TourOrchestrationContext";
import { createUserStepsConfig } from "@editor/components/onboarding/userStepsConfig";
import { createWhatsNewStepsConfig } from "@editor/components/onboarding/whatsNewStepsConfig";

type WorkbenchTourActions = ReturnType<typeof useTourOrchestration>;

/**
 * Everything a tour's step builder might need, resolved once by the tour host.
 * Each tour picks what it uses.
 */
export interface TourBuildContext {
  t: TFunction;
  workbench: WorkbenchTourActions;
  openFilesModal: () => void;
  closeFilesModal: () => void;
  openSettingsHelpSection: () => void;
}

export interface TourDefinition {
  id: string;
  build: (ctx: TourBuildContext) => StepType[];
}

/**
 * Registry of guided tours. Adding a tour is a single entry here — no changes
 * to the tour host. Tour ids are open strings so features can register their
 * own without editing a central union.
 */
export const TOUR_REGISTRY: Record<string, TourDefinition> = {
  tools: {
    id: "tools",
    build: ({
      t,
      workbench,
      openFilesModal,
      closeFilesModal,
      openSettingsHelpSection,
    }) =>
      Object.values(
        createUserStepsConfig({
          t,
          actions: {
            saveWorkbenchState: workbench.saveWorkbenchState,
            closeFilesModal,
            backToAllTools: workbench.backToAllTools,
            selectCropTool: workbench.selectCropTool,
            loadSampleFile: workbench.loadSampleFile,
            pinFile: workbench.pinFile,
            revealFileCardHoverMenu: workbench.revealFileCardHoverMenu,
            modifyCropSettings: workbench.modifyCropSettings,
            executeTool: workbench.executeTool,
            openFilesModal,
            openSettingsHelpSection,
          },
        }),
      ),
  },
  whatsnew: {
    id: "whatsnew",
    build: ({ t, workbench, openFilesModal, closeFilesModal }) =>
      Object.values(
        createWhatsNewStepsConfig({
          t,
          actions: {
            saveWorkbenchState: workbench.saveWorkbenchState,
            closeFilesModal,
            backToAllTools: workbench.backToAllTools,
            openFilesModal,
            loadSampleFile: workbench.loadSampleFile,
            switchToViewer: workbench.switchToViewer,
          },
        }),
      ),
  },
};

/** Default tour when a requested id is unknown or unset. */
export const DEFAULT_TOUR_TYPE = "whatsnew";

/** Resolves a tour's steps, falling back to the default tour for unknown ids. */
export function getTourSteps(
  tourType: string,
  ctx: TourBuildContext,
): StepType[] {
  const definition =
    TOUR_REGISTRY[tourType] ?? TOUR_REGISTRY[DEFAULT_TOUR_TYPE];
  return definition.build(ctx);
}
