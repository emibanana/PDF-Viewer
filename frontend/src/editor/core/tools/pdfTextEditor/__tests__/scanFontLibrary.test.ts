import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetLocalFontsCache } from "@editor/tools/pdfTextEditor/util/localFonts";
import { getExternalFontBytes } from "@editor/tools/pdfTextEditor/util/externalFonts";
import {
  BUNDLED_SCAN_FONTS,
  candidateFaces,
  deviceFontsCouldCover,
  loadBundledScanFaces,
  loadDeviceScanFaces,
  loadScriptScanFaces,
  _resetScanFacesForTests,
  scanFaceCssFamily,
  scanFaces,
  scanFacesGeneration,
  scanScriptsOf,
} from "@editor/tools/pdfTextEditor/util/scanFontLibrary";
import { FONT_DIR } from "@editor/tools/pdfTextEditor/__tests__/scanFixtures";

const fileBytes = new Map<string, ArrayBuffer>();

function bytesOf(file: string): ArrayBuffer {
  let bytes = fileBytes.get(file);
  if (!bytes) {
    bytes = new Uint8Array(readFileSync(path.join(FONT_DIR, file))).buffer;
    fileBytes.set(file, bytes);
  }
  return bytes;
}

/** The app's own `/fonts` route: serves the fixture files, 404s the rest, and can be told to fail one. */
const failing = new Set<string>();
const bundledFetch = vi.fn(async (url: string) => {
  const file = url.slice(url.lastIndexOf("/") + 1);
  if (failing.has(file)) return new Response(null, { status: 404 });
  try {
    return new Response(bytesOf(file));
  } catch {
    return new Response(null, { status: 404 });
  }
});

function labels(): string[] {
  return scanFaces().map((face) => face.label);
}

function fetched(): string[] {
  return bundledFetch.mock.calls.map(([url]) => url.split("/").pop() ?? "");
}

beforeEach(() => {
  failing.clear();
  bundledFetch.mockClear();
  vi.stubGlobal("fetch", bundledFetch);
  resetLocalFontsCache();
  _resetScanFacesForTests();
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete (window as unknown as { queryLocalFonts?: unknown }).queryLocalFonts;
});

describe("bundled scan faces", () => {
  it("builds the four bundled faces, each with its bold cut, from the app's own fonts", async () => {
    const before = scanFacesGeneration();
    await loadBundledScanFaces();

    const bundled = scanFaces().filter((face) => face.source === "bundled");
    expect(bundled.map((face) => face.label)).toEqual(
      BUNDLED_SCAN_FONTS.map((spec) => spec.label),
    );
    for (const face of bundled) {
      expect(face.bold).not.toBe(face.family);
      expect(face.metrics?.size).toBe(2);
    }
    expect(scanFacesGeneration()).toBeGreaterThan(before);
    expect(fetched()).toEqual(
      expect.arrayContaining(["Carlito-Regular.ttf", "Caladea-Bold.ttf"]),
    );
  });

  it("loads a face again after its download failed", async () => {
    failing.add("Caladea-Regular.ttf");
    await loadBundledScanFaces();
    expect(labels()).not.toContain("Cambria (Caladea)");

    failing.clear();
    await loadBundledScanFaces();
    expect(labels()).toContain("Cambria (Caladea)");
  });

  it("registers the bytes so the editor can embed them", async () => {
    await loadBundledScanFaces();

    expect(getExternalFontBytes("Carlito Bold")?.byteLength).toBe(
      bytesOf("Carlito-Bold.ttf").byteLength,
    );
  });

  it("lets the page draw the app's own copy, its bold cut under the regular family", async () => {
    const added: Array<[string, string]> = [];
    vi.stubGlobal(
      "FontFace",
      class {
        constructor(
          readonly family: string,
          _bytes: ArrayBuffer,
          readonly descriptors: { weight: string },
        ) {}
        load() {
          return Promise.resolve(this);
        }
      },
    );
    Object.defineProperty(document, "fonts", {
      configurable: true,
      value: {
        add: (f: { family: string; descriptors: { weight: string } }) =>
          added.push([f.family, f.descriptors.weight]),
      },
    });
    try {
      await loadBundledScanFaces();
      await vi.waitFor(() =>
        expect(added).toEqual(
          expect.arrayContaining([
            ["Carlito", "400"],
            ["Carlito", "700"],
          ]),
        ),
      );
      expect(scanFaceCssFamily("Carlito Bold")).toMatch(
        /^"Carlito Bold", "Carlito", /,
      );
    } finally {
      Reflect.deleteProperty(document, "fonts");
    }
  });
});

describe("script scan faces", () => {
  it("loads the bundled Arabic font once for Arabic text", async () => {
    await loadScriptScanFaces(scanScriptsOf("فاتورة رقم ٤٤٧١"));
    await loadScriptScanFaces(scanScriptsOf("فاتورة"));

    expect(
      labels().filter((label) => label === "Noto Sans Arabic"),
    ).toHaveLength(1);
    expect(
      fetched().filter((file) => file === "NotoSansArabic-Regular.ttf"),
    ).toHaveLength(1);
  });

  it("loads the bundled Hebrew and Thai fonts for their own text only", async () => {
    await loadScriptScanFaces(scanScriptsOf("חשבונית"));
    expect(labels()).toContain("Noto Sans Hebrew");
    expect(labels()).not.toContain("Noto Sans Thai");

    await loadScriptScanFaces(scanScriptsOf("ใบแจ้งหนี้"));
    expect(labels()).toContain("Noto Sans Thai");
  });

  it("asks for no bundled font for a script that only installed fonts draw", async () => {
    await loadScriptScanFaces(scanScriptsOf("請求書 お支払い"));

    expect(fetched()).toEqual([]);
  });

  it("tries again after the font download failed", async () => {
    failing.add("NotoSansHebrew-Regular.ttf");
    await loadScriptScanFaces(scanScriptsOf("חשבונית"));
    expect(labels()).not.toContain("Noto Sans Hebrew");

    failing.clear();
    await loadScriptScanFaces(scanScriptsOf("חשבונית"));
    expect(labels()).toContain("Noto Sans Hebrew");
  });

  it("offers the Liberation clones for Cyrillic but not where base-14 can draw", async () => {
    await loadScriptScanFaces(scanScriptsOf("Счёт для Ивана"));

    expect(labels()).toEqual(
      expect.arrayContaining([
        "Arial (Liberation Sans)",
        "Times New Roman (Liberation Serif)",
        "Courier New (Liberation Mono)",
      ]),
    );
    const cyrillic = candidateFaces("Счёт для Ивана").map((f) => f.label);
    expect(cyrillic).toContain("Arial (Liberation Sans)");
    expect(cyrillic).not.toContain("Helvetica / Arial");
    const latin = candidateFaces("Invoice for Jane").map((f) => f.label);
    expect(latin).toContain("Helvetica / Arial");
    expect(latin).not.toContain("Arial (Liberation Sans)");
  });
});

interface StubFace {
  family: string;
  style: string;
  file: string;
}

function stubDeviceFonts(faces: StubFace[]): void {
  (window as unknown as { queryLocalFonts: unknown }).queryLocalFonts =
    async () =>
      faces.map(({ family, style, file }) => ({
        family,
        style,
        fullName: `${family} ${style}`,
        postscriptName: `${family.replace(/ /g, "")}-${style}`,
        blob: async () => ({ arrayBuffer: async () => bytesOf(file) }),
      }));
}

describe("which scripts device fonts are tried for", () => {
  it("tries device fonts for Latin, Cyrillic and listed scripts", () => {
    expect(deviceFontsCouldCover("Invoice 4471 for Jane")).toBe(true);
    expect(deviceFontsCouldCover("Счёт для Ивана")).toBe(true);
    expect(deviceFontsCouldCover("청구서 4471")).toBe(true);
  });

  it("does not for a script no listed device font draws", () => {
    expect(deviceFontsCouldCover("ინვოისი 4471")).toBe(false);
  });
});

describe("device scan faces", () => {
  it("loads the bold cut of a family whose name contains a style word", async () => {
    stubDeviceFonts([
      {
        family: "Times New Roman",
        style: "Regular",
        file: "LiberationSerif-Regular.ttf",
      },
      { family: "Times New Roman", style: "Bold", file: "Carlito-Bold.ttf" },
    ]);
    expect(await loadDeviceScanFaces()).toBe(1);

    const times = scanFaces().find((face) => face.label === "Times New Roman");
    expect(times?.bold).toBe("Times New Roman Bold");
    expect(times?.metrics?.size).toBe(2);
  });

  it("asks again after the user declined", async () => {
    (window as unknown as { queryLocalFonts: unknown }).queryLocalFonts =
      async () => {
        throw new DOMException("denied", "NotAllowedError");
      };
    expect(await loadDeviceScanFaces()).toBe(0);

    stubDeviceFonts([
      { family: "Georgia", style: "Regular", file: "DejaVuSerif.ttf" },
    ]);
    expect(await loadDeviceScanFaces()).toBe(1);
  });

  it("reads a family again after reading its file failed", async () => {
    let failing = true;
    (window as unknown as { queryLocalFonts: unknown }).queryLocalFonts =
      async () => [
        {
          family: "Georgia",
          style: "Regular",
          fullName: "Georgia Regular",
          postscriptName: "Georgia-Regular",
          blob: async () => {
            if (failing) throw new Error("busy");
            return { arrayBuffer: async () => bytesOf("DejaVuSerif.ttf") };
          },
        },
      ];
    expect(await loadDeviceScanFaces()).toBe(0);

    failing = false;
    expect(await loadDeviceScanFaces()).toBe(1);
  });

  it("skips families base-14 already provides", async () => {
    stubDeviceFonts([
      { family: "Helvetica", style: "Regular", file: "Carlito-Regular.ttf" },
      { family: "Georgia", style: "Regular", file: "DejaVuSerif.ttf" },
    ]);
    expect(await loadDeviceScanFaces()).toBe(1);

    expect(scanFaces().filter((face) => face.family === "Helvetica")).toEqual([
      expect.objectContaining({ source: "base14" }),
    ]);
  });

  it("reads a script's installed fonts once that script turns up after Latin", async () => {
    stubDeviceFonts([
      { family: "Georgia", style: "Regular", file: "DejaVuSerif.ttf" },
      { family: "Yu Gothic", style: "Regular", file: "NotoSansJP-Regular.ttf" },
    ]);
    expect(await loadDeviceScanFaces()).toBe(1);

    await loadScriptScanFaces(scanScriptsOf("請求書 お支払い"));
    expect(await loadDeviceScanFaces()).toBe(2);
    expect(labels()).toEqual(expect.arrayContaining(["Georgia", "Yu Gothic"]));
  });

  it("keeps one face when two families share the same outlines", async () => {
    await loadScriptScanFaces(scanScriptsOf("发票"));
    stubDeviceFonts([
      { family: "Heiti SC", style: "Regular", file: "DejaVuSans.ttf" },
      { family: "Heiti TC", style: "Regular", file: "DejaVuSans.ttf" },
    ]);
    expect(await loadDeviceScanFaces()).toBe(1);
  });
});
