import { MantineProvider } from "@mantine/core";
import { act, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ScanHint } from "@editor/tools/pdfTextEditor/components/ScanHint";
import type { PageSnapshot } from "@editor/tools/pdfTextEditor/types";
import type { EditorStore } from "@editor/tools/pdfTextEditor/store/EditorStore";
import { isUnreadScan } from "@editor/tools/pdfTextEditor/util/ocrPage";

function scanPage(hasText = false): PageSnapshot {
  return {
    width: 600,
    height: 800,
    runs: hasText ? [{ id: "ocr-text", renderMode: 3 }] : [],
    images: [{ bounds: { x: 0, y: 0, width: 600, height: 800 } }],
  } as PageSnapshot;
}

function outlinedPage(letters: number, height = 3): PageSnapshot {
  return {
    width: 612,
    height: 792,
    runs: [],
    images: [{ bounds: { x: 40, y: 700, width: 80, height: 40 } }],
    shapes: Array.from({ length: letters }, (_, i) => ({
      bounds: {
        x: 40 + (i % 90) * 6,
        y: 600 - Math.floor(i / 90) * 12,
        width: 4,
        height,
      },
    })),
  } as unknown as PageSnapshot;
}

// Real text on a scan: `height` points of it across the whole width.
function typedScanPage(height: number): PageSnapshot {
  return {
    ...scanPage(),
    runs: [{ renderMode: 0, bounds: { x: 0, y: 0, width: 600, height } }],
  } as unknown as PageSnapshot;
}

const renderHint = (pages: PageSnapshot[], store?: EditorStore) =>
  render(
    <MantineProvider env="test">
      <ScanHint pages={pages} store={store} />
    </MantineProvider>,
  );

describe("ScanHint", () => {
  it("says a scanned page has no text to edit", () => {
    renderHint([scanPage()]);
    expect(screen.getByTestId("pdf-editor-scan-hint")).toHaveTextContent(
      "scanHint",
    );
  });

  it("says a page of letter-sized outlines has no text to edit", () => {
    renderHint([outlinedPage(1600)]);
    expect(screen.getByTestId("pdf-editor-scan-hint")).toHaveTextContent(
      "outlinedTextHint",
    );
  });

  it("does not call shape-drawn pages scanned images when both kinds are present", () => {
    renderHint([scanPage(), outlinedPage(1600)]);
    const hint = screen.getByTestId("pdf-editor-scan-hint");
    expect(hint).toHaveTextContent("unreadPagesHint");
    expect(hint).not.toHaveTextContent("scanHint");
  });

  it("stays silent for a page that already has text", () => {
    renderHint([scanPage(true)]);
    expect(
      screen.queryByTestId("pdf-editor-scan-hint"),
    ).not.toBeInTheDocument();
  });

  it("still calls a stamped scan unread, but not a page full of typed text", () => {
    expect(isUnreadScan(typedScanPage(16))).toBe(true);
    expect(isUnreadScan(typedScanPage(200))).toBe(false);
  });

  it("gives no count while some pages are still unread", async () => {
    const store = {
      document: { page: () => ({ loaded: false }) },
    } as unknown as EditorStore;
    renderHint([scanPage()], store);
    await act(async () => {}); // the language list arrives
    expect(screen.getByTestId("pdf-editor-scan-hint")).toHaveTextContent(
      "someUnreadHint",
    );
  });

  it("stays silent for a page with a few drawn shapes", () => {
    renderHint([outlinedPage(20)]);
    expect(
      screen.queryByTestId("pdf-editor-scan-hint"),
    ).not.toBeInTheDocument();
  });
});
