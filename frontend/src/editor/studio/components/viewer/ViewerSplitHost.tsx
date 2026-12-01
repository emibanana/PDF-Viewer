import { useState, type ReactNode } from "react";
import { useSplitView } from "@editor/services/splitView/splitViewStore";
import { SplitViewPane } from "@editor/components/viewer/splitView/SplitViewPane";
import "@editor/components/viewer/splitView/SplitViewPane.css";

/**
 * The viewer with the split view's second pane beside it. The viewer sits in the same element
 * whether the pane is open or not: moving it would remount it and lose its unsaved annotations.
 */
export function ViewerSplitHost({ children }: { children: ReactNode }) {
  const split = useSplitView();
  const [mainRoot, setMainRoot] = useState<HTMLElement | null>(null);
  return (
    <div className="split-host">
      <div className="split-host__main" ref={setMainRoot}>
        {children}
      </div>
      {split.open && <SplitViewPane mainRoot={mainRoot} />}
    </div>
  );
}
