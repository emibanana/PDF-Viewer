/** Core has no Markups List; the studio layer supplies one with the same path. */
export function MarkupsBottomDock() {
  return null;
}

/** Opens the Markups List at the selected markup's row; null where there is no list. */
export function useShowInMarkupsList(): (() => void) | null {
  return null;
}
