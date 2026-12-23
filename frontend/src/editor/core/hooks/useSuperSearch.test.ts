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

vi.mock("@editor/contexts/AppConfigContext", () => ({
  useAppConfig: vi.fn(),
}));

vi.mock("@editor/contexts/file/fileHooks", () => ({
  useFileActions: vi.fn(),
}));

vi.mock("@editor/auth/UseSession", () => ({
  useAuth: vi.fn(() => ({
    portalAccess: false,
    isAdmin: false,
    role: null,
  })),
}));

vi.mock("@editor/services/fileStorage", () => ({
  fileStorage: {
    getLeafStirlingFileStubs: vi.fn(),
  },
}));

vi.mock("@editor/data/processorSearchIndex", () => ({
  PROCESSOR_SEARCH_INDEX: [
    {
      id: "users",
      labelKey: "superSearch.processor.users",
      labelFallback: "Users",
      path: "/users",
      keywords: ["members"],
    },
    {
      id: "docs",
      labelKey: "superSearch.processor.docs",
      labelFallback: "Docs",
      path: "",
      externalUrl: "https://example.com/docs",
      keywords: ["manual"],
    },
  ],
}));

import type { TFunction } from "i18next";
import {
  assembleSuperSearchGroups,
  rankProcessorResults,
  rankSettingsResults,
} from "@editor/hooks/useSuperSearch";

const t = ((key: string, fallback?: string) =>
  fallback ?? key) as unknown as TFunction;

describe("useSuperSearch helpers", () => {
  it("drops empty groups and preserves the requested group order", () => {
    const groups = assembleSuperSearchGroups(
      {
        tools: [
          {
            key: "tool:rotate",
            group: "tools",
            title: "Rotate",
            score: 60,
            onSelect: vi.fn(),
          },
        ],
        processor: [
          {
            key: "processor:users",
            group: "processor",
            title: "Users",
            score: 70,
            onSelect: vi.fn(),
          },
        ],
      },
      t,
      ["processor", "settings", "tools", "files"],
    );

    expect(groups.map((group) => group.id)).toEqual(["processor", "tools"]);
    expect(groups.map((group) => group.label)).toEqual(["Processor", "Tools"]);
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

  it("keeps the Processor group closed until gates resolve, then opens it for single-user mode", () => {
    const selectEntry = vi.fn();

    expect(rankProcessorResults("members", t, null, selectEntry)).toEqual([]);

    const results = rankProcessorResults(
      "members",
      t,
      {
        isAdmin: false,
        loginEnabled: false,
      },
      selectEntry,
    );

    expect(results.map((result) => result.key)).toEqual(["processor:users"]);

    void results[0]?.onSelect();
    expect(selectEntry).toHaveBeenCalledWith(
      expect.objectContaining({ id: "users", path: "/users" }),
    );
  });

  it("opens the Processor group for a user with explicit portal access", () => {
    const results = rankProcessorResults(
      "members",
      t,
      {
        isAdmin: false,
        loginEnabled: true,
        portalAccessible: true,
      },
      vi.fn(),
    );

    expect(results.map((result) => result.key)).toEqual(["processor:users"]);
  });
});
