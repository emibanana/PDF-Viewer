import type React from "react";
import type { IconName } from "@editor/ui/Icon";

/** The sections the settings page has. */
export type NavKey = "general" | "about";

// Nav structure of the settings page. Lives here (not configNavSections) so
// consumers that only need the shape don't pull the whole section-component
// tree into their build's typecheck graph.
export interface ConfigNavItem {
  key: NavKey;
  label: string;
  /** One line under the page title. The page owns the header; sections don't repeat it. */
  description?: string;
  icon: IconName;
  component: React.ReactNode;
  disabled?: boolean;
  disabledTooltip?: string;
  badge?: string;
  badgeColor?: string;
  /**
   * The section draws its own page header and gutters, so the settings page
   * gives it the whole pane and keeps only the chrome it can't provide (the
   * mobile back button).
   */
  fullBleed?: boolean;
}

export interface ConfigNavSection {
  /** Stable across languages and layers: merge target, and the key the fold state is remembered under. */
  id?: string;
  title: string;
  items: ConfigNavItem[];
  /**
   * Where this group's items land when it merges into a group that already
   * exists (see mergeSettingsGroups). "lead" (the default) is for items that
   * stand in for superseded ones and should hold their place; "append" is for
   * additions, and for replacements of something that sat at the bottom.
   */
  mergeAt?: "lead" | "append";
}
