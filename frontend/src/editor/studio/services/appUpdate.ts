import { getVersion } from "@tauri-apps/api/app";
import { isTauriRuntime } from "@editor/services/tauriFiles";

const LATEST_RELEASE_URL = "https://api.github.com/repos/emibanana/PDF-Viewer/releases/latest";

export interface AvailableUpdate {
  version: string;
  /** The release page: it lists the installers and the notes. */
  url: string;
  publishedAt: string | null;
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
  const { tag_name: tag, html_url: url, published_at: publishedAt } = release as Record<string, unknown>;
  if (typeof tag !== "string" || typeof url !== "string" || !parseVersion(tag)) {
    throw new Error("Unexpected release data");
  }
  const latest = tag.replace(/^v/, "");
  if (!isNewerVersion(latest, current)) return { kind: "upToDate", current, latest };
  return {
    kind: "available",
    current,
    update: { version: latest, url, publishedAt: typeof publishedAt === "string" ? publishedAt : null },
  };
}
