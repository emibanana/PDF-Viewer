import { MantineProvider } from "@mantine/core";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ScanHint } from "@editor/tools/pdfTextEditor/components/ScanHint";
import type { PageSnapshot } from "@editor/tools/pdfTextEditor/types";

function scanPage(hasText = false): PageSnapshot {
  return {
    width: 600,
    height: 800,
    runs: hasText ? [{ id: "ocr-text" }] : [],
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

const renderHint = (pages: PageSnapshot[]) =>
  render(
    <MantineProvider env="test">
      <ScanHint pages={pages} />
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

  it("stays silent for a page with a few drawn shapes", () => {
    renderHint([outlinedPage(20)]);
    expect(
      screen.queryByTestId("pdf-editor-scan-hint"),
    ).not.toBeInTheDocument();
  });
});
