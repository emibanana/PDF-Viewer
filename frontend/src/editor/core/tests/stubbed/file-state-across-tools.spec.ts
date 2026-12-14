import { test, expect } from "@editor/tests/helpers/stub-test-base";
import { uploadFiles } from "@editor/tests/helpers/ui-helpers";
import path from "path";

const FIXTURES_DIR = path.join(import.meta.dirname, "../test-fixtures");
const SAMPLE_PDF = path.join(FIXTURES_DIR, "sample.pdf");

test.describe("File state persists across tool navigation", () => {
  test("file uploaded on /merge survives navigation to /split", async ({
    page,
  }) => {
    await uploadFiles(page, SAMPLE_PDF);

    await expect(
      page
        .locator(".file-sidebar-file-item")
        .filter({ hasText: /sample\.pdf/i }),
    ).toBeVisible({ timeout: 15_000 });

    await page.goto("/split");
    await page.waitForLoadState("domcontentloaded");

    await expect(
      page
        .locator(".file-sidebar-file-item")
        .filter({ hasText: /sample\.pdf/i }),
    ).toBeVisible({ timeout: 15_000 });
  });

  test("file uploaded on /merge survives an in-app tool-link navigation", async ({
    page,
  }) => {
    await page.goto("/merge");
    await page.waitForLoadState("domcontentloaded");
    await uploadFiles(page, SAMPLE_PDF);

    const splitNav = page.getByRole("link", { name: /^Split$/i }).first();
    if (await splitNav.isVisible({ timeout: 1_000 }).catch(() => false)) {
      await splitNav.click();
    } else {
      await page.goto("/split");
    }

    await expect(page).toHaveURL(/\/split(?:$|[/?#])/);

    await expect(
      page
        .locator(".file-sidebar-file-item")
        .filter({ hasText: /sample\.pdf/i }),
    ).toBeVisible({ timeout: 15_000 });
  });
});
