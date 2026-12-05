/** Device fonts from the desktop host, which reads the Windows font folders itself: the webview's Local Font Access API needs a permission prompt WebView2 may never show. Shadows the core module of the same path. */

import { invoke } from "@tauri-apps/api/core";
import { isTauriRuntime } from "@editor/services/tauriFiles";
import type { LocalFont } from "@editor/tools/pdfTextEditor/util/localFonts";

export type LocalFontPermission =
  | "granted"
  | "prompt"
  | "denied"
  | "unsupported";

interface InstalledFont {
  id: string;
  family: string;
  fullName: string;
  style: string;
  postscriptName: string;
}

const hostIdOf = new WeakMap<LocalFont, string>();

export function hasDeviceFontSource(): boolean {
  return isTauriRuntime();
}

export async function listDeviceFaces(): Promise<LocalFont[]> {
  if (!hasDeviceFontSource()) throw new Error("No device font source");
  const installed = await invoke<InstalledFont[]>("list_installed_fonts");
  return installed.map((face) => {
    const font: LocalFont = {
      family: face.family,
      fullName: face.fullName,
      style: face.style,
      postscriptName: face.postscriptName,
    };
    hostIdOf.set(font, face.id);
    return font;
  });
}

/** The whole file behind a face; a collection comes back whole and the caller picks the face. */
export async function readDeviceFace(
  face: LocalFont,
): Promise<Uint8Array | null> {
  const id = hostIdOf.get(face);
  if (!id) return null;
  try {
    const bytes = new Uint8Array(
      await invoke<ArrayBuffer>("read_installed_font", { id }),
    );
    return bytes.length > 0 ? bytes : null;
  } catch {
    return null;
  }
}

/** The host reads the font folders without asking, so there is nothing to grant. */
export async function localFontPermission(): Promise<LocalFontPermission> {
  return hasDeviceFontSource() ? "granted" : "unsupported";
}

export function watchLocalFontPermission(
  _listener: (permission: LocalFontPermission) => void,
): () => void {
  return () => {};
}
