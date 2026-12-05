import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";

const { originals } = vi.hoisted(() => ({
  originals: new Map<string, string>(),
}));
vi.mock(
  "@editor/tools/pdfTextEditor/util/documentFontCompletion",
  async (importOriginal) => {
    const real =
      await importOriginal<
        typeof import("@editor/tools/pdfTextEditor/util/documentFontCompletion")
      >();
    return {
      ...real,
      fontCompletionFor: (fontId: string) => {
        const family = originals.get(fontId);
        return family
          ? { family, source: "original" as const }
          : real.fontCompletionFor(fontId);
      },
    };
  },
);

import { selectedFontNote } from "@editor/tools/pdfTextEditor/util/selectedFontNote";
import {
  loadLocalFontBytes,
  resetLocalFontsCache,
} from "@editor/tools/pdfTextEditor/util/localFonts";
import { resetDeviceFontEmbedCache } from "@editor/tools/pdfTextEditor/util/deviceFontEmbed";
import {
  resetFontCompletions,
  setClosestFont,
} from "@editor/tools/pdfTextEditor/util/documentFontCompletion";
import type { PageSnapshot } from "@editor/tools/pdfTextEditor/types";

function bundledFont(name: string): ArrayBuffer {
  const bytes = readFileSync(
    path.resolve(
      __dirname,
      "../../../../../../../frontend/src/editor/core/tests/test-fixtures/fonts",
      name,
    ),
  );
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  );
}

function stubInstalledFonts(
  faces: Array<{ family: string; style: string; file: string }>,
): void {
  (window as unknown as { queryLocalFonts: unknown }).queryLocalFonts =
    async () =>
      faces.map(({ family, style, file }) => ({
        family,
        style,
        fullName: style === "Regular" ? family : `${family} ${style}`,
        postscriptName: `${family.replace(/ /g, "")}-${style}`,
        blob: async () => ({ arrayBuffer: async () => bundledFont(file) }),
      }));
}

const INSTALLED = [
  { family: "DejaVu Serif", style: "Bold", file: "DejaVuSerif-Bold.ttf" },
  {
    family: "Times New Roman",
    style: "Regular",
    file: "NotoSansHebrew-Regular.ttf",
  },
];

function run(id: string, fontId: string, text: string) {
  return {
    id,
    pageIndex: 0,
    bounds: { x: 0, y: 0, width: 10, height: 10 },
    matrix: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 },
    text,
    fontId,
    fontSize: 12,
    fill: { r: 0, g: 0, b: 0, a: 255 },
    fontSubset: false,
  };
}

function page(runs: ReturnType<typeof run>[]): PageSnapshot[] {
  return [
    {
      pageIndex: 0,
      width: 100,
      height: 100,
      revision: 0,
      dirty: false,
      runs,
      images: [],
      shapes: [],
    } as unknown as PageSnapshot,
  ];
}

describe("selectedFontNote", () => {
  beforeAll(async () => {
    resetLocalFontsCache();
    resetDeviceFontEmbedCache();
    stubInstalledFonts(INSTALLED);
    expect(await loadLocalFontBytes("DejaVu Serif Bold")).not.toBeNull();
    expect(await loadLocalFontBytes("Times New Roman")).not.toBeNull();
  });

  it("says nothing when a device face covers the run's text", () => {
    const pages = page([run("a", "device:DejaVu Serif Bold", "Hello 42")]);

    expect(selectedFontNote(pages, ["a"])).toBeNull();
  });

  it("names the glyphs a device face lacks and its serif fallback", () => {
    const pages = page([run("a", "device:DejaVu Serif Bold", "Hello 中文")]);

    expect(selectedFontNote(pages, ["a"])).toEqual({
      kind: "gap",
      name: "DejaVu Serif Bold",
      glyphs: "中 文",
      fallback: "Times",
    });
  });

  it("judges a device face with a standard name by its own coverage", () => {
    const pages = page([run("a", "device:Times New Roman", "שלום")]);

    const note = selectedFontNote(pages, ["a"]);

    expect(note).toMatchObject({
      kind: "gap",
      name: "Times New Roman",
      fallback: "Times",
    });
    expect(note?.kind === "gap" && note.glyphs.length).toBeGreaterThan(0);
  });

  it("names the fallback when a device face's coverage is unknown", () => {
    const pages = page([run("a", "device:Acme Sans", "Hello")]);

    expect(selectedFontNote(pages, ["a"])).toEqual({
      kind: "deviceUnknown",
      name: "Acme Sans",
      fallback: "Helvetica",
    });
  });

  it("keeps standard document fonts silent and unreadable embedded ones noted", () => {
    expect(
      selectedFontNote(page([run("a", "base14:Times-Roman", "Hi")]), ["a"]),
    ).toBeNull();
    expect(
      selectedFontNote(page([run("a", "pdf:0:Acme Sans", "Hi")]), ["a"]),
    ).toEqual({ kind: "embeddedUnknown" });
  });

  it("names the font that completes an embedded one, and how sure it is", () => {
    const pages = page([run("a", "pdf:41:Acme Sans", "Hi")]);

    setClosestFont("pdf:41:Acme Sans", "Times-Roman");

    expect(selectedFontNote(pages, ["a"])).toEqual({
      kind: "completed",
      name: "Times-Roman",
      source: "closest",
    });
    resetFontCompletions();
    expect(selectedFontNote(pages, ["a"])).toEqual({ kind: "embeddedUnknown" });
  });

  it("claims the same font only when every selected font is completed by it", () => {
    const pages = page([
      { ...run("a", "pdf:42:Acme Sans", "Hi"), fontSubset: true },
      { ...run("b", "pdf:43:Acme Sans Bold", "Hi"), fontSubset: true },
    ]);
    originals.set("pdf:42:Acme Sans", "Times-Roman");
    setClosestFont("pdf:43:Acme Sans Bold", "Times-Roman");

    try {
      expect(selectedFontNote(pages, ["a", "b"])).toEqual({
        kind: "completed",
        name: "Times-Roman",
        source: "closest",
      });
    } finally {
      originals.clear();
      resetFontCompletions();
    }
  });

  it("judges a document font by its own coverage, not a device face of the same name", () => {
    const pages = page([
      run("a", "device:DejaVu Serif Bold", "Hi"),
      run("b", "pdf:0:DejaVu Serif Bold", "Hi"),
    ]);

    expect(selectedFontNote(pages, ["b"])).toEqual({ kind: "embeddedUnknown" });
  });

  it("says nothing for a selection mixing device and document fonts", () => {
    const pages = page([
      run("a", "device:Acme Sans", "Hi"),
      run("b", "pdf:0:Acme Sans", "Hi"),
    ]);

    expect(selectedFontNote(pages, ["a", "b"])).toBeNull();
  });
});
