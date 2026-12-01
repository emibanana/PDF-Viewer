import { test, expect } from "@editor/tests/helpers/stub-test-base";
import path from "path";

const SAMPLE_PDF = path.join(
  import.meta.dirname,
  "../test-fixtures/sample.pdf",
);

/**
 * In-document search lives in the rail's Search tab; the viewer's page bar has
 * no search button of its own. A smoke test that the tab opens and takes a
 * query catches the most damaging regression (search unreachable after a
 * rail or reader refactor).
 */
test.describe("Reader - in-document text search", () => {
  test("search tab is reachable from the rail and accepts a query", async ({
    page,
  }) => {
    await page.goto("/");
    await page.waitForLoadState("domcontentloaded");

    // The `files-button` native picker is mocked globally
    // (suppressNativeFilePicker), so the click is safe cross-browser; set the
    // files on the hidden input directly.
    await page.getByTestId("files-button").click();
    await page.locator('[data-testid="file-input"]').setInputFiles(SAMPLE_PDF);

    // The rail takes its controls from the viewer, so the document has to be
    // open before it has a search to reach.
    await expect(page.getByText(/\/\s*\d+/).first()).toBeVisible({
      timeout: 30_000,
    });

    await expect(
      page.getByRole("button", { name: /^Search PDF$/i }),
    ).toHaveCount(0);

    await page.getByTestId("search-rail").click();

    const input = page.getByTestId("search-input");
    await expect(input).toBeVisible({ timeout: 5_000 });
    await input.fill("page");
    await expect(input).toHaveValue("page");
  });
});
