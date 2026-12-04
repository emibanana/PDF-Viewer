import type { AppConfig } from "@editor/types/appConfig";
import type { DesktopInstall } from "@editor/components/shared/config/configSections/preferences/preferencesCardProps";

/** Whether the preferences page has a Software updates card to show. Builds with their own update check shadow this. */
export function hasSoftwareUpdates(
  config: AppConfig | null | undefined,
  desktopInstall?: DesktopInstall,
): boolean {
  return Boolean(config?.appVersion || desktopInstall);
}
