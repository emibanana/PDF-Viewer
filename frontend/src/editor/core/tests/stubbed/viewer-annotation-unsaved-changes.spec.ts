import {
  expectSaved,
  expectUnsaved,
  exportedAnnotationCounts,
} from "@editor/tests/helpers/ui-helpers";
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
  await page.waitForTimeout(2_000);
  return firstPage;
}

async function highlightSomeText(
  page: import("@playwright/test").Page,
  firstPage: import("@playwright/test").Locator,
) {
  const box = await firstPage.boundingBox();
  if (!box) throw new Error("Page wrapper has no bounding box");
  const y = box.y + box.height * 0.105;
  await page.mouse.move(box.x + box.width * 0.15, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.6, y, { steps: 15 });
  await page.mouse.up();

  const highlight = page.getByRole("button", { name: "Highlight" }).first();
  await expect(highlight).toBeVisible({ timeout: 5_000 });
  await highlight.click();
  await page.waitForTimeout(1_000);
}

/** Form Editor goes through the tool switch guard, unlike plain tool-panel nav. */
async function switchToFormEditor(page: import("@playwright/test").Page) {
  await page.getByRole("button", { name: "Form Editor" }).first().click();
  await page.waitForTimeout(700);
}

function viewerCursor(page: import("@playwright/test").Page) {
  return page.evaluate(() => {
    const pageEl = document.querySelector<HTMLElement>('[data-page-index="0"]');
    return pageEl?.parentElement
      ? getComputedStyle(pageEl.parentElement).cursor
      : null;
  });
}

test("leaving for another tool keeps a highlight without asking", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const firstPage = await loadViewer(page);
  await highlightSomeText(page, firstPage);
  await expectUnsaved(page);
  await switchToFormEditor(page);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect
    .poll(async () => (await exportedAnnotationCounts(page))[0])
    .toBeGreaterThan(0);
});

test("undoing the only annotation leaves nothing unsaved", async ({ page }) => {
  test.setTimeout(120_000);
  const firstPage = await loadViewer(page);
  await highlightSomeText(page, firstPage);

  const undo = page.getByRole("button", { name: "Undo" }).first();
  await expect(undo).toBeEnabled({ timeout: 5_000 });
  await undo.click();
  await expectSaved(page, { timeout: 10_000 });
});

test("entering manual redact mode keeps annotations without asking", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const firstPage = await loadViewer(page);
  await highlightSomeText(page, firstPage);

  await page
    .getByRole("button", { name: "Redact", exact: true })
    .first()
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect
    .poll(() => viewerCursor(page), { timeout: 15_000 })
    .toBe("crosshair");
  await expect
    .poll(async () => (await exportedAnnotationCounts(page))[0])
    .toBeGreaterThan(0);
});
