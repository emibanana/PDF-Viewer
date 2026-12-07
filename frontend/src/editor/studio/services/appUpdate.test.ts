import { afterEach, describe, expect, it, vi } from "vitest";
import { checkForAppUpdate, isNewerVersion, parseVersion, pickInstaller, pickMacDmgUrl } from "./appUpdate";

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

describe("pickInstaller", () => {
  const asset = (name: string, extra: Record<string, unknown> = {}) => ({
    name,
    browser_download_url: `https://github.com/o/r/releases/download/v1/${name}`,
    size: 100,
    ...extra,
  });
  const digest = `sha256:${"AB".repeat(32)}`;

  it("picks the per-user x64 MSI over the all-users one", () => {
    const picked = pickInstaller([
      asset("PDF-Viewer_1.0.0_x64_system.msi"),
      asset("PDF-Viewer_1.0.0_x64_user.msi", { digest }),
    ]);
    expect(picked).toEqual({
      name: "PDF-Viewer_1.0.0_x64_user.msi",
      url: "https://github.com/o/r/releases/download/v1/PDF-Viewer_1.0.0_x64_user.msi",
      size: 100,
      sha256: "ab".repeat(32),
    });
  });

  it("leaves the checksum out when GitHub published none", () => {
    expect(pickInstaller([asset("PDF-Viewer_1.0.0_x64_user.msi")])?.sha256).toBeNull();
  });

  it("returns null without a per-user installer", () => {
    expect(pickInstaller([asset("PDF-Viewer_1.0.0_x64_system.msi")])).toBeNull();
    expect(pickInstaller(undefined)).toBeNull();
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
      update: {
        version: "0.3.0",
        url: "https://example.test/r",
        publishedAt: "2026-12-01T00:00:00Z",
        installer: null,
      },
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

describe("pickMacDmgUrl", () => {
  const url = (name: string) => `https://github.com/o/r/releases/download/v1/${name}`;
  const entry = (name: string) => ({ name, browser_download_url: url(name) });

  it("finds the macOS .dmg and ignores other assets", () => {
    const dmg = "PDF-Viewer_1.0.0_macos_universal.dmg";
    expect(pickMacDmgUrl([entry("PDF-Viewer_1.0.0_x64_user.msi"), entry(dmg)])).toBe(url(dmg));
    expect(pickMacDmgUrl([entry("PDF-Viewer_1.0.0_x64_user.msi")])).toBeNull();
  });
});
