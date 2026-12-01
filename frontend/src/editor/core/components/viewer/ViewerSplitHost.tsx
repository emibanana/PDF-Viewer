import type { ReactNode } from "react";

/**
 * Wraps the viewer so a build can place a second document beside it. Core shows the viewer alone;
 * the studio build shadows this file (`studio/components/viewer/ViewerSplitHost.tsx`). It always
 * wraps, open or not, so opening the second pane never remounts the viewer and drops its unsaved
 * annotations.
 */
export function ViewerSplitHost({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
