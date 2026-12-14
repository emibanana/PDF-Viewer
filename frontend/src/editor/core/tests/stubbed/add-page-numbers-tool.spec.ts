import { test, expect } from "@editor/tests/helpers/stub-test-base";
import { uploadFiles } from "@editor/tests/helpers/ui-helpers";
import path from "path";

const SAMPLE_PDF = path.join(
  import.meta.dirname,
  "../test-fixtures/sample.pdf",
);

/**
 * A config-validation effect that fails to mark the form valid leaves the run
 * button disabled after a file arrives.
 */
test.describe("Add Page Numbers tool — config validation", () => {
  test("the run button appears once a PDF is uploaded", async ({ page }) => {
    await page.goto("/add-page-numbers");
    await page.waitForLoadState("domcontentloaded");

    const runBtn = page.locator('[data-tour="run-button"]');
    await expect(
      page.getByText("Add Page Numbers", { exact: true }).first(),
    ).toBeVisible();
    await expect(runBtn).toHaveCount(0);

    await uploadFiles(page, SAMPLE_PDF);

    // After upload the run button should enable (default position selected)
    await expect(runBtn).toBeEnabled({ timeout: 5_000 });
  });
});
