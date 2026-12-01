import { afterEach, describe, expect, it, vi } from "vitest";
import { checkForAppUpdate, isNewerVersion, parseVersion } from "./appUpdate";

vi.mock("@tauri-apps/api/app", () => ({ getVersion: vi.fn() }));

describe("parseVersion", () => {
  it("reads plain and v-prefixed release versions", () => {
    expect(parseVersion("0.2.2")).toEqual([0, 2, 2]);
    expect(parseVersion("v1.10")).toEqual([1, 10]);
  });

  it("rejects anything that is not a plain release version", () => {
    expect(parseVersion("1.2.3-beta")).toBeNull();
    expect(parseVersion("latest")).toBeNull();
  });
});

describe("isNewerVersion", () => {
  it("compares each part as a number", () => {
    expect(isNewerVersion("0.2.10", "0.2.9")).toBe(true);
    expect(isNewerVersion("0.3.0", "0.2.99")).toBe(true);
    expect(isNewerVersion("0.2.2", "0.2.2")).toBe(false);
    expect(isNewerVersion("0.2.1", "0.2.2")).toBe(false);
  });

  it("treats a missing part as zero", () => {
    expect(isNewerVersion("1.0", "1.0.0")).toBe(false);
    expect(isNewerVersion("1.0.1", "1.0")).toBe(true);
  });

  it("never reports an unparseable version as newer", () => {
    expect(isNewerVersion("1.0.0-rc1", "0.9.0")).toBe(false);
  });
});

describe("checkForAppUpdate", () => {
  afterEach(() => vi.unstubAllGlobals());

  const answer = (body: unknown, ok = true, status = 200) =>
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok, status, json: async () => body }));

  it("reports a newer release with its page", async () => {
    answer({ tag_name: "v0.3.0", html_url: "https://example.test/r", published_at: "2026-12-01T00:00:00Z" });
    await expect(checkForAppUpdate("0.2.2")).resolves.toEqual({
      kind: "available",
      current: "0.2.2",
      update: { version: "0.3.0", url: "https://example.test/r", publishedAt: "2026-12-01T00:00:00Z" },
    });
  });

  it("reports up to date when the latest release is the running one", async () => {
    answer({ tag_name: "v0.2.2", html_url: "https://example.test/r" });
    await expect(checkForAppUpdate("0.2.2")).resolves.toEqual({ kind: "upToDate", current: "0.2.2", latest: "0.2.2" });
  });

  it("throws when GitHub refuses or sends unexpected data", async () => {
    answer({}, false, 403);
    await expect(checkForAppUpdate("0.2.2")).rejects.toThrow("403");
    answer({ tag_name: "nightly", html_url: "https://example.test/r" });
    await expect(checkForAppUpdate("0.2.2")).rejects.toThrow("Unexpected");
  });
});
