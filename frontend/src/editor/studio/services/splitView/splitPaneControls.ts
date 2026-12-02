/**
 * What the shared bar can ask of the second pane that is not state: the pane owns the scroll
 * element, so it registers the page jump while it is mounted.
 */
export interface SplitPaneControls {
  /** Scrolls to a 1-based page. */
  goToPage: (page: number) => void;
}

let controls: SplitPaneControls | null = null;

export function registerSplitPaneControls(next: SplitPaneControls): () => void {
  controls = next;
  return () => {
    if (controls === next) controls = null;
  };
}

export function getSplitPaneControls(): SplitPaneControls | null {
  return controls;
}
