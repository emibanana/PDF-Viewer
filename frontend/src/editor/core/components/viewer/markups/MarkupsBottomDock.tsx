/** Core has no Markups List; the studio layer supplies one with the same path. */
export function MarkupsBottomDock() {
  return null;
}

export interface MarkupsListToggle {
  open: boolean;
  toggle: () => void;
}

/** Opens the Markups List at the selected markup's row, or closes it; null where there is no list. */
export function useMarkupsListToggle(): MarkupsListToggle | null {
  return null;
}
