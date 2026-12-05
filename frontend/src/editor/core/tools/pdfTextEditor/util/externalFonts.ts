import {
  getLocalFaceKey,
  getLocalFontBytes,
  loadedLocalFonts,
  loadLocalFont,
  normaliseName,
  subscribeLocalFonts,
  type LocalFont,
  type LocalFontLoad,
} from "@editor/tools/pdfTextEditor/util/localFonts";

export function loadedExternalFonts(): LocalFont[] | null {
  return loadedLocalFonts();
}

export function subscribeExternalFonts(listener: () => void): () => void {
  return subscribeLocalFonts(listener);
}

export function getExternalFontBytes(family: string): Uint8Array | null {
  return getLocalFontBytes(family);
}

export function externalFaceKey(family: string): string {
  const local = getLocalFaceKey(family);
  return local ? `local:${local}` : normaliseName(family);
}

/** A family's bytes from the installed fonts, or why there are none. */
export function loadExternalFont(family: string): Promise<LocalFontLoad> {
  return loadLocalFont(family);
}

export async function loadExternalFontBytes(
  family: string,
): Promise<Uint8Array | null> {
  const load = await loadExternalFont(family);
  return "bytes" in load ? load.bytes : null;
}
