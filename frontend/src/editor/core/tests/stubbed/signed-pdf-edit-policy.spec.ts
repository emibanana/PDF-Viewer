import type { Page } from "@playwright/test";
import path from "node:path";
import { test, expect } from "@editor/tests/helpers/stub-test-base";
import { uploadFiles } from "@editor/tests/helpers/ui-helpers";

const SIGNED = path.join(
  import.meta.dirname,
  "../test-fixtures/signed-sample.pdf",
);

// Blocking edits to signed PDFs was a server setting, so the app always allows
// them; the blocking rules themselves are covered in pdfAccessService.test.ts.
async function openSigned(page: Page, route: string) {
  await page.goto(route, { waitUntil: "domcontentloaded" });
  await uploadFiles(page, SIGNED);
  await expect(page.locator('[data-page-index="0"]').first()).toBeVisible({
    timeout: 30_000,
  });
}

const unavailable = (page: Page) =>
  page.getByRole("button", {
    name: "Why signed-sample.pdf is unavailable",
    exact: true,
  });

test("Annotate edits a signed PDF", async ({ page }) => {
  await openSigned(page, "/annotate");
  await expect(
    page.getByRole("button", { name: "Highlight", exact: true }),
  ).toBeVisible({ timeout: 30_000 });
  await expect(unavailable(page)).toHaveCount(0);
});

test("the form editor edits a signed PDF", async ({ page }) => {
  await openSigned(page, "/form-fill");
  await expect(
    page
      .locator(".mantine-SegmentedControl-label")
      .filter({ hasText: "Prepare" }),
  ).toBeVisible({ timeout: 30_000 });
  await expect(unavailable(page)).toHaveCount(0);
});

test("the viewer shows no signed lock chip", async ({ page }) => {
  await openSigned(page, "/editor");
  await expect(page.getByTestId("annotations-toggle")).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByText("Signed: edits blocked")).toHaveCount(0);
});

test("Add Text accepts a signed PDF", async ({ page }) => {
  await openSigned(page, "/add-text");
  await expect(
    page.getByPlaceholder("Enter the text you want to add"),
  ).toBeVisible({ timeout: 30_000 });
  await expect(unavailable(page)).toHaveCount(0);
});

test("Adjust Contrast accepts a signed PDF", async ({ page }) => {
  await openSigned(page, "/adjust-contrast");
  await expect(page.locator('[data-tour="run-button"]')).toBeEnabled({
    timeout: 30_000,
  });
  await expect(unavailable(page)).toHaveCount(0);
});

// Its run button waits for a password, so its presence is what counts.
test("Add Password accepts a signed PDF", async ({ page }) => {
  await openSigned(page, "/add-password");
  await expect(page.locator('[data-tour="run-button"]')).toBeVisible({
    timeout: 30_000,
  });
  await expect(unavailable(page)).toHaveCount(0);
});
