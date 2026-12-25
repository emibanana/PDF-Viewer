import { getVersion } from "@tauri-apps/api/app";
import { isTauriRuntime } from "@editor/services/tauriFiles";
import { isLinuxDesktop } from "@editor/utils/hotkeys";

const LATEST_RELEASE_URL = "https://api.github.com/repos/emibanana/PDF-Viewer/releases/latest";

/** The per-user x64 installer of a release; the one the app downloads and runs itself. */
export interface UpdateInstaller {
  name: string;
  /** Direct download URL on github.com. */
  url: string;
  size: number | null;
  /** Lowercase hex SHA-256 from the release data, when GitHub published one. */
  sha256: string | null;
}

export interface AvailableUpdate {
  version: string;
  /** The release page: it lists the installers and the notes. */
  url: string;
  publishedAt: string | null;
  /** Null when the release has no per-user x64 installer; the user is then sent to the release page. */
  installer: UpdateInstaller | null;
}

export type UpdateCheckResult =
  | { kind: "upToDate"; current: string; latest: string }
  | { kind: "available"; current: string; update: AvailableUpdate };

/** The numeric parts of `1.2.3` or `v1.2.3`; null for anything that is not a plain release version. */
export function parseVersion(text: string): number[] | null {
  const match = /^v?(\d+(?:\.\d+)*)$/.exec(text.trim());
  return match ? match[1].split(".").map(Number) : null;
}

/** True when `candidate` is a higher release version than `current`. An unparseable version is never newer. */
export function isNewerVersion(candidate: string, current: string): boolean {
  const next = parseVersion(candidate);
  const now = parseVersion(current);
  if (!next || !now) return false;
  const length = Math.max(next.length, now.length);
  for (let i = 0; i < length; i++) {
    const a = next[i] ?? 0;
    const b = now[i] ?? 0;
    if (a !== b) return a > b;
  }
  return false;
}

const USER_INSTALLER_NAME = /_x64_user\.msi$/i;

/** The per-user x64 MSI among a release's assets, or null. */
export function pickInstaller(assets: unknown): UpdateInstaller | null {
  if (!Array.isArray(assets)) return null;
  for (const asset of assets as Record<string, unknown>[]) {
    const { name, browser_download_url: url, size, digest } = asset ?? {};
    if (typeof name !== "string" || typeof url !== "string" || !USER_INSTALLER_NAME.test(name)) continue;
    const sha = typeof digest === "string" ? /^sha256:([0-9a-f]{64})$/i.exec(digest) : null;
    return {
      name,
      url,
      size: typeof size === "number" ? size : null,
      sha256: sha ? sha[1].toLowerCase() : null,
    };
  }
  return null;
}

const MAC_DMG_NAME = /_macos_universal\.dmg$/i;

/** The download link of the release's macOS .dmg, or null. */
export function pickMacDmgUrl(assets: unknown): string | null {
  if (!Array.isArray(assets)) return null;
  for (const asset of assets as Record<string, unknown>[]) {
    const { name, browser_download_url: url } = asset ?? {};
    if (typeof name === "string" && typeof url === "string" && MAC_DMG_NAME.test(name)) return url;
  }
  return null;
}

const onMac = (): boolean => /Macintosh|Mac OS X/.test(globalThis.navigator?.userAgent ?? "");

/** The running app's version, or null outside the desktop app. */
export async function getAppVersion(): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  try {
    return await getVersion();
  } catch {
    return null;
  }
}

/**
 * Asks GitHub for the latest published release (drafts and pre-releases are not returned) and compares
 * it with `current`. Throws when GitHub cannot be reached or answers with something unexpected, so a
 * caller can tell "up to date" from "could not check".
 */
export async function checkForAppUpdate(current: string, signal?: AbortSignal): Promise<UpdateCheckResult> {
  const response = await fetch(LATEST_RELEASE_URL, {
    headers: { Accept: "application/vnd.github+json" },
    signal,
  });
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
  const release: unknown = await response.json();
  const {
    tag_name: tag,
    html_url: url,
    published_at: publishedAt,
    assets,
  } = release as Record<string, unknown>;
  if (typeof tag !== "string" || typeof url !== "string" || !parseVersion(tag)) {
    throw new Error("Unexpected release data");
  }
  const latest = tag.replace(/^v/, "");
  if (!isNewerVersion(latest, current)) return { kind: "upToDate", current, latest };
  return {
    kind: "available",
    current,
    update: {
      version: latest,
      // The in-app installer is a Windows MSI; on a Mac the link is the .dmg, or the release
      // page while the build is still attaching it; on Linux it is the release page, which has
      // both the .deb and the AppImage.
      url: onMac() ? (pickMacDmgUrl(assets) ?? url) : url,
      publishedAt: typeof publishedAt === "string" ? publishedAt : null,
      installer: onMac() || isLinuxDesktop() ? null : pickInstaller(assets),
    },
  };
}
