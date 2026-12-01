import { isTauriRuntime } from "@editor/services/tauriFiles";
import { setPopoutOpen } from "@editor/services/markups/popoutStore";

/** Carries the `main-` prefix the window capability matches, so the pop-out gets the same permissions as the main window. */
const WINDOW_LABEL = "main-markups-list";
const POPOUT_PATH = "/markups-popout";

/**
 * Opens the Markups List in its own window, maximised so it can fill a second monitor, or brings
 * it forward if it is already open. In the desktop app the window is owned by the window that
 * opened it, so closing that one closes it too; in a browser it is a popup.
 */
export async function openMarkupsPopout(title: string): Promise<void> {
  setPopoutOpen(true);
  if (!isTauriRuntime()) {
    window.open(POPOUT_PATH, "markups-list", "popup,width=1200,height=800");
    return;
  }
  const { WebviewWindow } = await import("@tauri-apps/api/webviewWindow");
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  const existing = await WebviewWindow.getByLabel(WINDOW_LABEL);
  if (existing) {
    await existing.unminimize();
    await existing.setFocus();
    return;
  }
  const popout = new WebviewWindow(WINDOW_LABEL, {
    url: POPOUT_PATH,
    title,
    parent: getCurrentWindow(),
    maximized: true,
    focus: true,
  });
  void popout.once("tauri://error", () => setPopoutOpen(false));
}
