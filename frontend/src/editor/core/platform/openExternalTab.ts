/**
 * Opens a link that came out of a PDF. The single sink for those, so it sanitises even when the
 * caller already has: `window.open` on a `javascript:` URL executes it in the app's own origin.
 * Goes through `openExternal`, since the desktop webview ignores `window.open`.
 */
import { openExternal } from "@editor/platform/openExternal";
import { getExternalHref } from "@editor/utils/externalUrl";

export type OpenExternalTab = (url: string) => Promise<void>;

export const openExternalTab: OpenExternalTab = async (
  url: string,
): Promise<void> => {
  const safeHref = getExternalHref(url);
  if (!safeHref) {
    console.warn("[openExternalTab] Refused to open unsafe URL:", url);
    return;
  }
  await openExternal(safeHref);
};
