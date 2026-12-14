import { test, expect } from "@editor/tests/helpers/stub-test-base";
import { openSettings, revealInPicker } from "@editor/tests/helpers/ui-helpers";

test.describe("2. Main Dashboard / Home Page", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/editor");
  });

  test.describe("2.1 Dashboard Layout and Tool Categories", () => {
    test("should display all navigation elements and tool categories", async ({
      page,
    }) => {
      await expect(
        page.locator('[data-testid="file-input"]').first(),
      ).toBeAttached({ timeout: 10000 });
      await expect(
        page.locator('[data-testid="config-button"]').first(),
      ).toBeVisible();

      // Tool search lives in the global super search bar, always mounted.
      await expect(page.getByPlaceholder(/search/i).first()).toBeVisible();

      // Both wings are fixed open, so they are on screen with nothing to press.
      await expect(
        page.locator('[data-sidebar="file-sidebar"]').first(),
      ).toBeVisible();
      await expect(
        page.locator('[data-sidebar="tool-panel"]').first(),
      ).toBeVisible();

      const categories = [
        "Recommended",
        "Signing",
        "Document Security",
        "Verification",
        "Document Review",
        "Page Formatting",
        "Extraction",
        "Removal",
        "General",
      ];

      for (const category of categories) {
        const header = await revealInPicker(
          page,
          page.getByText(category, { exact: true }).first(),
        );
        await expect(header).toBeVisible({ timeout: 10000 });
      }
    });
  });

  test.describe("2.2 Dashboard - Recommended Tools", () => {
    test("should display recommended tools and navigate to merge", async ({
      page,
    }) => {
      const recommendedTools = [
        /PDF Text Editor/i,
        /Merge/i,
        /Compare/i,
        /Redact/i,
      ];

      for (const tool of recommendedTools) {
        await expect(page.getByText(tool).first()).toBeVisible({
          timeout: 10000,
        });
      }

      await page
        .getByText(/^Merge$/i)
        .first()
        .click();

      await expect(page).toHaveURL(/\/merge/, { timeout: 10000 });

      await page.goto("/editor");

      // Tool search lives in the global super search bar, always mounted.
      await expect(page.getByPlaceholder(/search/i).first()).toBeVisible();
    });
  });

  test.describe("2.3 Dashboard - File Upload Area", () => {
    test("should display file upload area with buttons", async ({ page }) => {
      const uploadButton = page
        .getByRole("button", { name: /open file/i })
        .first();
      await expect(uploadButton).toBeVisible({ timeout: 10000 });
    });
  });

  test.describe("2.4 Dashboard - Legal Links", () => {
    test("legal links live in Settings → About, not in a footer", async ({
      page,
    }) => {
      await expect(
        page.locator('[data-testid="config-button"]').first(),
      ).toBeVisible({ timeout: 10000 });

      // The dashboard footer (survey + legal links) was removed
      await expect(page.locator(".footer-link")).toHaveCount(0);
      await expect(page.getByText("Survey")).toHaveCount(0);

      await openSettings(page);
      const legalNav = page
        .locator(".modal-nav-item")
        .filter({ hasText: "About" })
        .first();
      await expect(legalNav).toBeVisible({ timeout: 10000 });
      await legalNav.click();

      await expect(page.getByText("Privacy Policy").first()).toBeVisible({
        timeout: 10000,
      });
      await expect(page.getByText(/Terms/i).first()).toBeVisible({
        timeout: 10000,
      });
    });
  });
});
