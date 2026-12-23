// @vitest-environment node
import React from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("react-router-dom", () => ({
  useNavigate: vi.fn(),
}));

vi.mock("@editor/contexts/ToolWorkflowContext", () => ({
  useToolWorkflow: vi.fn(),
}));

vi.mock("@editor/contexts/NavigationContext", () => ({
  useNavigationActions: vi.fn(),
}));

vi.mock("@editor/contexts/ViewerContext", () => ({
  ViewerContext: React.createContext(null),
}));

vi.mock("@editor/contexts/file/fileHooks", () => ({
  useFileActions: vi.fn(),
}));

vi.mock("@editor/services/fileStorage", () => ({
  fileStorage: {
    getLeafStirlingFileStubs: vi.fn(),
  },
}));

import type { TFunction } from "i18next";
import {
  assembleSuperSearchGroups,
  rankSettingsResults,
} from "@editor/hooks/useSuperSearch";

const t = ((key: string, fallback?: string) =>
  fallback ?? key) as unknown as TFunction;

describe("useSuperSearch helpers", () => {
  it("drops empty groups and puts files and tools before settings", () => {
    const groups = assembleSuperSearchGroups(
      {
        settings: [
          {
            key: "setting:general:setting-theme",
            group: "settings",
            title: "Theme",
            score: 70,
            onSelect: vi.fn(),
          },
        ],
        tools: [
          {
            key: "tool:rotate",
            group: "tools",
            title: "Rotate",
            score: 60,
            onSelect: vi.fn(),
          },
        ],
      },
      t,
    );

    expect(groups.map((group) => group.id)).toEqual(["tools", "settings"]);
    expect(groups.map((group) => group.label)).toEqual(["Tools", "Settings"]);
  });

  it("deep-links a setting to its row, above bare section matches", () => {
    const openSettings = vi.fn();
    const results = rankSettingsResults("theme", t, openSettings);

    expect(results[0]?.key).toBe("setting:general:setting-theme");
    void results[0]?.onSelect();
    expect(openSettings).toHaveBeenCalledWith("general", "setting-theme");
  });

  it("offers no setting that needs a server or an account", () => {
    for (const query of ["smtp", "password", "database", "endpoint"]) {
      expect(rankSettingsResults(query, t, vi.fn())).toEqual([]);
    }
  });
});
