import type { NavKey } from "@editor/components/shared/config/types";

/**
 * Retired section keys and the section that now holds their content, so a
 * bookmark or search result for a folded row still lands on the right page
 * instead of falling through to whichever row happens to be first.
 */
export const BASE_SECTION_ALIASES: Partial<Record<string, NavKey>> = {
  help: "about",
  legal: "about",
  frontendThirdPartyLicenses: "about",
  hotkeys: "general",
};
