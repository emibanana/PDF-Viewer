import { BASE_PATH } from "@editor/constants/app";

/**
 * Base URL of the fallback fonts the app bundles in `public/fonts`.
 *
 * Must stay absolute: the PDFium engine resolves it inside a blob-based worker,
 * where a root-relative path would resolve against the blob URL and fail to load.
 */
export function getFontBaseUrl(): string {
  if (typeof window === "undefined") return `${BASE_PATH}/fonts`;
  return `${window.location.origin}${BASE_PATH}/fonts`;
}
