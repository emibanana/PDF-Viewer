import { useState, type DragEvent, type ReactNode } from "react";
import { setSplitActivePane, useSplitView } from "@editor/services/splitView/splitViewStore";
import { useOverlayOpen } from "@editor/services/overlay/overlayStore";
import { SplitDropOverlay } from "@editor/components/viewer/splitView/SplitDropOverlay";
import { SplitViewBar } from "@editor/components/viewer/splitView/SplitViewBar";
import { SplitViewPane } from "@editor/components/viewer/splitView/SplitViewPane";
import { OverlayBar } from "@editor/components/viewer/overlay/OverlayBar";
import { OverlayPane } from "@editor/components/viewer/overlay/OverlayPane";
import "@editor/components/viewer/splitView/SplitViewPane.css";

const isFileDrag = (event: DragEvent<HTMLElement>) => event.dataTransfer.types.includes("Files");

/**
 * The viewer with the split view's second pane beside it, or the overlay compare over all of it.
 * The viewer sits in the same element whether either is open or not: moving it would remount it
 * and lose its unsaved annotations, so the overlay hides it instead. Open, the host also carries
 * the one bar of whichever is showing.
 */
export function ViewerSplitHost({ children }: { children: ReactNode }) {
  const split = useSplitView();
  const overlayOpen = useOverlayOpen() && !split.open;
  const [mainRoot, setMainRoot] = useState<HTMLElement | null>(null);
  const [dropTarget, setDropTarget] = useState(false);

  // Only marks the viewer's side: the drop itself bubbles to the workbench, which opens the file
  // in the viewer, so this must not claim the event.
  const markDrop = (event: DragEvent<HTMLElement>) => {
    if (split.open && isFileDrag(event)) setDropTarget(true);
  };
  const clearDrop = (event: DragEvent<HTMLElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropTarget(false);
  };

  return (
    <div className="split-host">
      <div
        className={overlayOpen ? "split-host__main split-host__main--covered" : "split-host__main"}
        ref={setMainRoot}
        onPointerEnter={() => split.open && setSplitActivePane("main")}
        onPointerDown={() => split.open && setSplitActivePane("main")}
        onDragEnter={markDrop}
        onDragOver={markDrop}
        onDragLeave={clearDrop}
        onDrop={() => setDropTarget(false)}
      >
        {children}
        {split.open && dropTarget && <SplitDropOverlay />}
      </div>
      {split.open && <SplitViewPane mainRoot={mainRoot} />}
      {split.open && <SplitViewBar />}
      {overlayOpen && <OverlayPane />}
      {overlayOpen && <OverlayBar />}
    </div>
  );
}
