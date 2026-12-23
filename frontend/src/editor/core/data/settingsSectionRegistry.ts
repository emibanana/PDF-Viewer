import { NavKey } from "@editor/components/shared/config/types";

/**
 * A whole settings section (nav tab), described as pure data so the global
 * super search can offer section-level results.
 *
 * Component-free on purpose: the always-mounted top bar imports it, and pulling
 * the settings components in here would defeat the lazy-loaded settings page.
 * A section belongs here only if the settings nav (`configNavSections`) renders
 * it, or search would link to a page that does not exist.
 */
export interface SettingsSectionEntry {
  /** Nav key; used for the `/settings/{key}` deep link. */
  key: NavKey;
  /** i18n key for the display label. */
  labelKey: string;
  /** English fallback / default for the label. */
  labelFallback: string;
  /**
   * The nav group this section sits under ("Preferences",
   * "About") — shown as result context.
   * Same keys the nav builder uses.
   */
  groupLabelKey?: string;
  groupLabelFallback?: string;
  /** Extra English terms to match against (synonyms, related words). */
  keywords?: string[];
}

export const SETTINGS_SECTION_REGISTRY: SettingsSectionEntry[] = [
  {
    key: "general",
    labelKey: "settings.general.title",
    labelFallback: "General",
    keywords: [
      "theme",
      "language",
      "appearance",
      "preferences",
      "startup",
      "hotkey",
      "shortcut",
      "keybinding",
      "keyboard",
    ],
    groupLabelKey: "settings.preferences.title",
    groupLabelFallback: "Preferences",
  },
  {
    key: "about",
    labelKey: "settings.about.title",
    labelFallback: "About",
    keywords: [
      "about",
      "tours",
      "walkthrough",
      "legal",
      "terms",
      "privacy",
      "licence",
      "license",
      "attribution",
      "dependencies",
    ],
    groupLabelKey: "settings.about.title",
    groupLabelFallback: "About",
  },
];
