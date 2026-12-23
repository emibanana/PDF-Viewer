import { NavKey } from "@editor/components/shared/config/types";

/**
 * A single, searchable setting *row* on the settings page.
 *
 * Lets the global super search deep-link to an individual control: navigating
 * to `/settings/{section}#{anchor}`, where `anchor` is the DOM `id` on that
 * control's row or card (see SettingsPage's focus-scroll effect).
 */
export interface SettingsSearchEntry {
  /** Settings section this row lives in (nav key, e.g. "general"). */
  section: NavKey;
  /** DOM id on the control's row, and its `#slug` in the URL. */
  anchor: string;
  /** i18n key for the display label. */
  labelKey: string;
  /** English fallback / default for the label. */
  labelFallback: string;
  /** Extra English terms to match against (synonyms, related words). */
  keywords?: string[];
}

/**
 * Every live setting. Super search matches only these labels and keywords, so a
 * setting without a row here cannot be found.
 */
export const SETTINGS_SEARCH_INDEX: SettingsSearchEntry[] = [
  {
    section: "general",
    anchor: "setting-theme",
    labelKey: "settings.general.theme",
    labelFallback: "Theme",
    keywords: ["dark", "light", "mode", "appearance", "colour", "color"],
  },
  {
    section: "general",
    anchor: "setting-language",
    labelKey: "settings.general.language",
    labelFallback: "Language",
    keywords: ["locale", "translation", "i18n"],
  },
  {
    section: "general",
    anchor: "setting-tool-picker-mode",
    labelKey: "settings.general.defaultToolPickerMode",
    labelFallback: "Default tool picker mode",
    keywords: ["sidebar", "fullscreen", "tools", "panel"],
  },
  {
    section: "general",
    anchor: "setting-startup-view",
    labelKey: "settings.general.defaultStartupView",
    labelFallback: "Default view on launch",
    keywords: ["startup", "launch", "home", "reader", "automate"],
  },
  {
    section: "general",
    anchor: "setting-reader-zoom",
    labelKey: "settings.general.defaultViewerZoom",
    labelFallback: "Default reader zoom",
    keywords: ["zoom", "viewer", "fit width", "fit page", "magnification"],
  },
  {
    section: "general",
    anchor: "setting-hide-unavailable-tools",
    labelKey: "settings.general.hideUnavailableTools",
    labelFallback: "Hide unavailable tools",
    keywords: ["disabled", "greyed", "tools"],
  },
  {
    section: "general",
    anchor: "setting-hide-unavailable-conversions",
    labelKey: "settings.general.hideUnavailableConversions",
    labelFallback: "Hide unavailable conversions",
    keywords: ["disabled", "convert", "conversions"],
  },
  {
    section: "general",
    anchor: "defaultApp",
    labelKey: "settings.preferences.defaultApp.title",
    labelFallback: "Default PDF app",
    keywords: ["windows", "open with", "file association", "double-click"],
  },
  {
    section: "general",
    anchor: "softwareUpdates",
    labelKey: "settings.general.updates.title",
    labelFallback: "Software Updates",
    keywords: ["version", "check for updates", "upgrade", "install"],
  },
  {
    section: "general",
    anchor: "setting-hotkeys-search",
    labelKey: "settings.hotkeys.title",
    labelFallback: "Keyboard Shortcuts",
    keywords: ["hotkey", "shortcut", "keybinding", "keyboard"],
  },
  {
    section: "about",
    anchor: "help",
    labelKey: "settings.help.label",
    labelFallback: "Tours",
    keywords: ["tour", "walkthrough", "guide", "onboarding", "help"],
  },
  {
    section: "about",
    anchor: "legal",
    labelKey: "settings.legal.label",
    labelFallback: "Legal",
    keywords: ["terms", "conditions", "privacy", "policy"],
  },
  {
    section: "about",
    anchor: "frontendThirdPartyLicenses",
    labelKey: "settings.licenses.frontendLabel",
    labelFallback: "Frontend Licenses",
    keywords: [
      "licence",
      "license",
      "attribution",
      "dependencies",
      "open source",
    ],
  },
];
