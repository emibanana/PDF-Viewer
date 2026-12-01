/**
 * Lets a surface that adds files for its own purpose keep the viewer where it is. Adding files
 * while the viewer shows a document normally moves the viewer to the newest one (HomePage); the
 * split view's second pane adds the file dropped on it to show it there, not in the viewer.
 */
const SETTLE_MS = 300;

let holds = 0;

/**
 * Suppresses the viewer's jump to newly added files until the returned release is called. The
 * jump is decided on the render after the files land, so the hold outlives the release briefly.
 */
export function holdViewerJump(): () => void {
  holds++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    setTimeout(() => {
      holds--;
    }, SETTLE_MS);
  };
}

export function isViewerJumpHeld(): boolean {
  return holds > 0;
}
