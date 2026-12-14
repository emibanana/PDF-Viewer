import path from "path";
import type { Page } from "@playwright/test";
import { test, expect } from "@editor/tests/helpers/stub-test-base";
import { uploadFiles } from "@editor/tests/helpers/ui-helpers";

test.use({ filesViewMode: "grid" });

const SAMPLE = path.join(import.meta.dirname, "../test-fixtures/sample.pdf");

const rows = (page: Page) => page.locator(".file-sidebar-file-item");

/** Hover the first sidebar row (the kebab only shows on hover) and open it. */
async function openKebab(page: Page): Promise<void> {
  const row = rows(page).first();
  await row.hover();
  await row.locator(".file-sidebar-kebab-btn").click();
  await expect(page.getByRole("menu")).toBeVisible();
}

test("the kebab lists the file's actions under its full name", async ({
  page,
}) => {
  await uploadFiles(page, SAMPLE);
  await openKebab(page);

  const menu = page.getByRole("menu");
  await expect(menu.locator(".file-sidebar-kebab-header-name")).toHaveText(
    "sample.pdf",
  );
  // Type · size · date - the row itself has no space for the size.
  await expect(menu.locator(".file-sidebar-kebab-header-meta")).toContainText(
    "PDF",
  );
  // A lone upload lands in the viewer, so the toggle offers the way out.
  await expect(
    menu.getByRole("menuitem", { name: "Close viewer" }),
  ).toBeVisible();
  await expect(
    menu.getByRole("menuitem", { name: "Save", exact: true }),
  ).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "Rename" })).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "Duplicate" })).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "Delete" })).toBeVisible();
});

test("Download saves the file under its current name", async ({ page }) => {
  await uploadFiles(page, SAMPLE);
  await openKebab(page);

  const download = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: "Save", exact: true }).click();
  expect((await download).suggestedFilename()).toBe("sample.pdf");
});

test("Rename updates the row and survives a reload", async ({ page }) => {
  await uploadFiles(page, SAMPLE);
  await openKebab(page);
  await page.getByRole("menuitem", { name: "Rename" }).click();

  // Only the base name is editable; the extension is re-applied on submit.
  const input = page.getByLabel("File name");
  await expect(input).toHaveValue("sample");
  await input.fill("quarterly report");
  await page.getByRole("button", { name: "Rename" }).click();

  await expect(rows(page).first()).toContainText("quarterly report.pdf");

  // The name is metadata in IndexedDB, so it must outlive the page.
  await page.reload();
  await expect(rows(page).first()).toContainText("quarterly report.pdf");
});

test("Duplicate adds a copy to the library", async ({ page }) => {
  await uploadFiles(page, SAMPLE);
  await openKebab(page);
  await page.getByRole("menuitem", { name: "Duplicate" }).click();

  await expect(rows(page)).toHaveCount(2);
  await expect(rows(page).filter({ hasText: "sample (copy).pdf" })).toHaveCount(
    1,
  );
});
