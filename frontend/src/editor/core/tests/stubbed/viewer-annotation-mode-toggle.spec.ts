import {
  expectSaved,
  expectUnsaved,
  exportedAnnotationCounts,
} from "@editor/tests/helpers/ui-helpers";
import fs from "node:fs";
import path from "path";
import { test, expect } from "@editor/tests/helpers/stub-test-base";

const SAMPLE_PDF = path.join(
  import.meta.dirname,
  "../test-fixtures/sample.pdf",
);

async function loadViewer(page: import("@playwright/test").Page) {
  await page.goto("/editor");
  await page
    .locator('[data-testid="file-input"], [data-testid="landing-file-input"]')
    .first()
    .setInputFiles(SAMPLE_PDF);
  const firstPage = page.locator('[data-page-index="0"]').first();
  await expect(firstPage).toBeVisible({ timeout: 30_000 });
  await expect(firstPage.locator(".pdf-selection-layer")).toBeAttached({
    timeout: 15_000,
  });
  return firstPage;
}

test("the annotations button leaves annotation mode when clicked again", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await loadViewer(page);

  const toggle = page.getByTestId("annotations-toggle");
  await expect(toggle).toBeVisible({ timeout: 10_000 });
  await expect(toggle).toHaveAttribute("aria-pressed", "false");

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true", {
    timeout: 15_000,
  });
  await expect(page).toHaveURL(/\/annotate/);
  const highlightTool = page.getByRole("button", {
    name: "Highlight",
    exact: true,
  });
  await expect(highlightTool).toBeVisible({ timeout: 20_000 });

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false", {
    timeout: 15_000,
  });
  await expect(highlightTool).not.toBeVisible();
  await expect(page).not.toHaveURL(/\/annotate/);

  // Leaving the tool is a mode change, not a document change: the page stays
  // mounted and selectable.
  const firstPage = page.locator('[data-page-index="0"]').first();
  await expect(firstPage).toBeVisible();
  await expect(firstPage.locator(".pdf-selection-layer")).toBeAttached();
});

test("exiting with pending annotations keeps them without asking", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const firstPage = await loadViewer(page);

  const toggle = page.getByTestId("annotations-toggle");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true", {
    timeout: 15_000,
  });
  await expect(
    page.getByRole("button", { name: "Highlight", exact: true }),
  ).toBeVisible({ timeout: 20_000 });

  const box = await firstPage.boundingBox();
  if (!box) throw new Error("Page wrapper has no bounding box");
  const y = box.y + box.height * 0.105;
  await page.mouse.move(box.x + box.width * 0.15, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.6, y, { steps: 15 });
  await page.mouse.up();
  const highlight = page
    .locator('[data-text-selection-menu] button[aria-label="Highlight"]')
    .first();
  await expect(highlight).toBeVisible({ timeout: 5_000 });
  await highlight.click();
  await expectUnsaved(page, { timeout: 10_000 });

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false", {
    timeout: 15_000,
  });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect
    .poll(async () => (await exportedAnnotationCounts(page))[0])
    .toBeGreaterThan(0);
  await expect(page).not.toHaveURL(/\/annotate/);
});

const FORM_PDF = path.join(
  import.meta.dirname,
  "../test-fixtures/form-editor/all-field-types.pdf",
);

async function savedTextValue(page: import("@playwright/test").Page) {
  const downloadPromise = page.waitForEvent("download", { timeout: 20_000 });
  await page
    .getByRole("button", { name: "Save as", exact: true })
    .first()
    .click();
  const { PDFDocument } = await import("@cantoo/pdf-lib");
  const saved = await PDFDocument.load(
    fs.readFileSync(await (await downloadPromise).path()),
  );
  return saved.getForm().getTextField("text").getText();
}

test("a value typed into a form field is saved with the file", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto("/editor");
  await page
    .locator('[data-testid="file-input"], [data-testid="landing-file-input"]')
    .first()
    .setInputFiles(FORM_PDF);
  const field = page.getByRole("textbox", { name: "text", exact: true });
  await field.fill("Typed answer", { timeout: 30_000 });
  await field.press("Tab");
  await expectUnsaved(page);
  expect(await savedTextValue(page)).toBe("Typed answer");

  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  await expectSaved(page, { timeout: 20_000 });
  expect(await savedTextValue(page)).toBe("Typed answer");
});
