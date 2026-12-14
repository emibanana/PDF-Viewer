// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { openExternalTab } from "../../core/platform/openExternalTab";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("../services/tauriFiles", () => ({ isTauriRuntime: () => true }));

describe("a link in a PDF, in the desktop app", () => {
  it("is handed to the default browser", async () => {
    await openExternalTab("https://example.com/drawings");

    expect(invoke).toHaveBeenCalledWith("plugin:opener|open_url", { url: "https://example.com/drawings" });
  });
});
