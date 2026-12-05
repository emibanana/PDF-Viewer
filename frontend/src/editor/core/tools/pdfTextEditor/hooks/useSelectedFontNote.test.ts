import { readFileSync } from "node:fs";
import path from "node:path";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useSelectedFontNote } from "@editor/tools/pdfTextEditor/hooks/useSelectedFontNote";
import type { EditorViewState } from "@editor/tools/pdfTextEditor/store/EditorStore";
import type { SelectionState } from "@editor/tools/pdfTextEditor/types";
import {
  loadLocalFontBytes,
  resetLocalFontsCache,
} from "@editor/tools/pdfTextEditor/util/localFonts";
import { resetDeviceFontEmbedCache } from "@editor/tools/pdfTextEditor/util/deviceFontEmbed";

const SERIF_BOLD_TTF = readFileSync(
  path.resolve(
    __dirname,
    "../../../../../../../frontend/src/editor/core/tests/test-fixtures/fonts/DejaVuSerif-Bold.ttf",
  ),
);

const STATE = {
  pages: [
    {
      pageIndex: 0,
      runs: [
        {
          id: "a",
          pageIndex: 0,
          text: "Hello",
          fontId: "device:DejaVu Serif Bold",
          fontSubset: false,
        },
      ],
    },
  ],
} as unknown as EditorViewState;

const SELECTION = { runIds: ["a"] } as unknown as SelectionState;

describe("useSelectedFontNote", () => {
  beforeEach(() => {
    resetLocalFontsCache();
    resetDeviceFontEmbedCache();
    (window as unknown as { queryLocalFonts: unknown }).queryLocalFonts =
      async () => [
        {
          family: "DejaVu Serif",
          style: "Bold",
          fullName: "DejaVu Serif Bold",
          postscriptName: "DejaVuSerif-Bold",
          blob: async () => ({
            arrayBuffer: async () =>
              SERIF_BOLD_TTF.buffer.slice(
                SERIF_BOLD_TTF.byteOffset,
                SERIF_BOLD_TTF.byteOffset + SERIF_BOLD_TTF.byteLength,
              ),
          }),
        },
      ];
  });

  afterEach(() => {
    delete (window as unknown as { queryLocalFonts?: unknown }).queryLocalFonts;
  });

  it("drops the unknown-coverage note once the installed face is read", async () => {
    const { result } = renderHook(() => useSelectedFontNote(STATE, SELECTION));
    expect(result.current).toBe("pdfTextEditor.inspector.fontUnknownCoverage");

    await act(async () => {
      await loadLocalFontBytes("DejaVu Serif Bold");
    });

    expect(result.current).toBeNull();
  });
});
