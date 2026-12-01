/** The studio build always checks GitHub for new releases, so the card is always there. */
export function hasSoftwareUpdates(_config?: unknown, _desktopInstall?: unknown): boolean {
  return true;
}
