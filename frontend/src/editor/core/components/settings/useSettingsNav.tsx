import { useConfigNavSections } from "@editor/components/shared/config/configNavSections";
import type { SettingsNav } from "@editor/components/settings/settingsNavTypes";
import { BASE_SECTION_ALIASES } from "@editor/data/settingsAliases";

export type { SettingsNav };

/**
 * The settings sections this build ships.
 *
 * @param onLeave closes settings — the Help tours need the page out of the way
 *   before they can run.
 */
export function useSettingsNav(onLeave: () => void): SettingsNav {
  const sections = useConfigNavSections(onLeave);
  return { sections, aliases: BASE_SECTION_ALIASES };
}
