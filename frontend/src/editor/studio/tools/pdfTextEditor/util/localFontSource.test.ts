import { beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
const isTauri = vi.hoisted(() => vi.fn(() => true));

vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("../../../services/tauriFiles", () => ({ isTauriRuntime: isTauri }));

import {
  hasDeviceFontSource,
  listDeviceFaces,
  localFontPermission,
  readDeviceFace,
} from "./localFontSource";

describe("host font source", () => {
  beforeEach(() => {
    invoke.mockReset();
    isTauri.mockReturnValue(true);
  });

  it("lists the installed faces and reads one back by its host id", async () => {
    invoke.mockImplementation(
      async (command: string, args?: { id: string }) => {
        if (command === "list_installed_fonts") {
          return [
            {
              id: "0/segoeui.ttf#0",
              family: "Segoe UI",
              fullName: "Segoe UI",
              style: "Regular",
              postscriptName: "SegoeUI",
            },
          ];
        }
        expect(args).toEqual({ id: "0/segoeui.ttf#0" });
        return new Uint8Array([1, 2, 3]).buffer;
      },
    );

    const [face] = await listDeviceFaces();
    expect(face).toMatchObject({
      family: "Segoe UI",
      postscriptName: "SegoeUI",
    });
    expect(await readDeviceFace(face)).toEqual(new Uint8Array([1, 2, 3]));
  });

  it("returns null when the host refuses the read", async () => {
    invoke.mockResolvedValueOnce([
      { id: "x", family: "A", fullName: "A", style: "", postscriptName: "A" },
    ]);
    const [face] = await listDeviceFaces();
    invoke.mockRejectedValueOnce(new Error("unknown font"));
    expect(await readDeviceFace(face)).toBeNull();
  });

  it("needs no permission under the desktop host and is unsupported outside it", async () => {
    expect(await localFontPermission()).toBe("granted");
    isTauri.mockReturnValue(false);
    expect(hasDeviceFontSource()).toBe(false);
    expect(await localFontPermission()).toBe("unsupported");
    await expect(listDeviceFaces()).rejects.toThrow();
  });
});
