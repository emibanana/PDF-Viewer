import { useEffect, useMemo, useState } from "react";
import { getLocalFontFallbackConfig } from "@editor/services/pdfiumFontFallback";
import { loadSystemFontUrls } from "@editor/services/systemFonts";

type FontUrls = Record<string, string>;

const NO_SYSTEM_FONTS: FontUrls = {};
let loadedSystemFontUrls: FontUrls | null = null;
// Started on import so the lookup has settled by the time a document opens:
// every config change rebuilds the PDFium engine, worker and WASM included.
const systemFontUrlsPromise: Promise<FontUrls> = loadSystemFontUrls()
  .catch(() => NO_SYSTEM_FONTS)
  .then((urls) => {
    loadedSystemFontUrls =
      Object.keys(urls).length > 0 ? urls : NO_SYSTEM_FONTS;
    return loadedSystemFontUrls;
  });

/**
 * PDFium fallback-font configuration.
 *
 * Fonts the host can serve from the operating system replace the bundled ones
 * once they are known; until then the bundled files are used. The config keeps
 * its identity unless the fonts it names change.
 */
export function useFontFallbackConfig() {
  const [systemFontUrls, setSystemFontUrls] = useState<FontUrls>(
    () => loadedSystemFontUrls ?? NO_SYSTEM_FONTS,
  );

  useEffect(() => {
    if (loadedSystemFontUrls) return undefined;
    let cancelled = false;
    void systemFontUrlsPromise.then((urls) => {
      if (!cancelled) setSystemFontUrls(urls);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return useMemo(
    () => getLocalFontFallbackConfig(systemFontUrls),
    [systemFontUrls],
  );
}
