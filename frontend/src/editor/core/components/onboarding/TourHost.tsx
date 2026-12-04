import { useCallback, useEffect, useMemo, useState } from "react";
import { type StepType } from "@reactour/tour";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import OnboardingTour, {
  type AdvanceArgs,
  type CloseArgs,
} from "@editor/components/onboarding/OnboardingTour";
import { useTourRequest } from "@editor/components/onboarding/useTourRequest";
import { getTourSteps } from "@editor/components/onboarding/tourRegistry";
import { useTourOrchestration } from "@editor/contexts/TourOrchestrationContext";
import { useFilesModalContext } from "@editor/contexts/FilesModalContext";
import "@editor/components/onboarding/OnboardingTour.css";

/**
 * Runs the guided tours. A tour starts only on a `START_TOUR_EVENT`, which the
 * Tours card in Settings dispatches; nothing opens one on its own.
 */
export default function TourHost() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [isTourOpen, setIsTourOpen] = useState(false);
  const [tourType, setTourType] = useState("whatsnew");
  const { requestedTourType, tourRequested, clearTourRequest } =
    useTourRequest();
  const { openFilesModal, closeFilesModal } = useFilesModalContext();
  const tourOrch = useTourOrchestration();

  const isRTL =
    typeof document !== "undefined"
      ? document.documentElement.dir === "rtl"
      : false;

  const tourSteps = useMemo<StepType[]>(
    () =>
      getTourSteps(tourType, {
        t,
        workbench: tourOrch,
        openFilesModal,
        closeFilesModal,
        openSettingsHelpSection: () => navigate("/settings/help"),
      }),
    [tourType, t, tourOrch, openFilesModal, closeFilesModal, navigate],
  );

  useEffect(() => {
    if (!tourRequested) return;
    setTourType(requestedTourType);
    setIsTourOpen(true);
    clearTourRequest();
  }, [tourRequested, requestedTourType, clearTourRequest]);

  const finishTour = useCallback(() => {
    setIsTourOpen(false);
    tourOrch.restoreWorkbenchState();
  }, [tourOrch]);

  const handleAdvanceTour = useCallback(
    ({ setCurrentStep, currentStep, steps, setIsOpen }: AdvanceArgs) => {
      if (!steps) return;
      if (currentStep === steps.length - 1) {
        setIsOpen(false);
        finishTour();
      } else {
        setCurrentStep((s) => (s === steps.length - 1 ? 0 : s + 1));
      }
    },
    [finishTour],
  );

  const handleCloseTour = useCallback(
    (args: CloseArgs) => {
      args.setIsOpen(false);
      finishTour();
    },
    [finishTour],
  );

  return (
    <OnboardingTour
      isOpen={isTourOpen}
      tourSteps={tourSteps}
      tourType={tourType}
      isRTL={isRTL}
      t={t}
      onAdvance={handleAdvanceTour}
      onClose={handleCloseTour}
    />
  );
}
