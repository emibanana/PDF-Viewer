import { Suspense, lazy } from "react";
import { useLocation } from "react-router-dom";
import HomePage from "@editor/pages/HomePage";
import { LoadingFallback } from "@editor/components/shared/LoadingFallback";
import { stripBasePath } from "@editor/constants/app";
import { usePdfEngineWarmUp } from "@editor/hooks/usePdfEngineWarmUp";

// Its own chunk: the settings tree is large, and most sessions never open it.
const SettingsPage = lazy(() => import("@editor/pages/SettingsPage"));

function AppContent() {
  const { pathname } = useLocation();
  const path = stripBasePath(pathname);

  if (path.startsWith("/settings")) {
    return (
      <Suspense fallback={<LoadingFallback />}>
        <SettingsPage />
      </Suspense>
    );
  }

  return <HomePage />;
}

/** The editor's routes, including catch-all entries. */
export function AppRoot() {
  usePdfEngineWarmUp();
  return <AppContent />;
}
