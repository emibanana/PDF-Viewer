import { invoke } from "@tauri-apps/api/core";
import { isTauriRuntime } from "@editor/services/tauriFiles";

/** Opens `url` in the user's default browser; the app window never navigates to it. */
export const openExternal = async (url: string): Promise<void> => {
  if (isTauriRuntime()) {
    await invoke("plugin:opener|open_url", { url });
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
};
