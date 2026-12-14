import { test, expect } from "@editor/tests/helpers/stub-test-base";
import type { Page } from "@playwright/test";
import path from "path";
import { uploadFiles } from "@editor/tests/helpers/ui-helpers";
import { fileRows, viewFileRow } from "@editor/tests/helpers/pdf-text-editor";

const SAMPLE_PDF = path.join(
  import.meta.dirname,
  "../test-fixtures/sample.pdf",
);
const PARAGRAPH_PDF = path.join(
  import.meta.dirname,
  "../test-fixtures/paragraph-sample.pdf",
);

/** The name on the file-list row the viewer, and so the editor, has open. */
function openFile(page: Page) {
  return page.locator(".file-sidebar-file-item.viewed .file-sidebar-file-name");
}

/** Shows `name` in the viewer from its file-list row; the editor follows. */
async function viewFile(page: Page, name: string): Promise<void> {
  await viewFileRow(fileRows(page, name).first());
}

async function openEditorWithTwoFiles(page: Page): Promise<void> {
  await page.goto("/pdf-text-editor", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("pdf-editor-root")).toBeVisible({
    timeout: 30_000,
  });
  await uploadFiles(page, [SAMPLE_PDF, PARAGRAPH_PDF]);
  // Two files land on the file list; viewing one starts editing it.
  await viewFile(page, "sample.pdf");
  await expect(openFile(page)).toHaveText("sample.pdf", { timeout: 60_000 });
  await expect(page.getByTestId("pdf-editor-page-0")).toBeVisible({
    timeout: 60_000,
  });
}

async function makeAnEdit(page: Page): Promise<void> {
  await page.evaluate(() => {
    const el = document.querySelector<HTMLElement>(
      '[data-testid^="pdf-editor-run-"]',
    );
    if (!el) throw new Error("no run overlay in the DOM");
    el.focus();
    const selection = window.getSelection();
    if (!selection) throw new Error("no Selection api");
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    selection.removeAllRanges();
    selection.addRange(range);
    document.execCommand("insertText", false, "GUARDED");
  });
  await expect(page.getByTestId("pdf-editor-dirty-dot")).toBeVisible({
    timeout: 15_000,
  });
}

function editedRun(page: Page) {
  return page
    .locator('[data-testid^="pdf-editor-run-"]')
    .filter({ hasText: "GUARDED" });
}

async function pickOtherFile(page: Page, opened: string): Promise<string> {
  const other = opened === "sample.pdf" ? "paragraph-sample.pdf" : "sample.pdf";
  await viewFile(page, other);
  return other;
}

test.describe("PDF text editor - unsaved-changes guard", () => {
  test("switching files commits the edit without asking", async ({ page }) => {
    test.setTimeout(180_000);
    await openEditorWithTwoFiles(page);
    await makeAnEdit(page);

    const other = await pickOtherFile(page, "sample.pdf");
    await expect(openFile(page)).toHaveText(other, { timeout: 60_000 });
    await expect(page.getByTestId("unsaved-discard")).toBeHidden();

    await viewFile(page, "sample.pdf");
    await expect(editedRun(page)).toBeVisible({ timeout: 60_000 });
  });

  test("a clean document switches with no prompt at all", async ({ page }) => {
    test.setTimeout(180_000);
    await openEditorWithTwoFiles(page);
    const opened = (await openFile(page).innerText()).trim();

    const other = await pickOtherFile(page, opened);

    await expect(openFile(page)).toHaveText(other, {
      timeout: 60_000,
    });
    await expect(page.getByTestId("unsaved-discard")).toBeHidden();
  });

  test("closing the tool commits the edit without asking", async ({ page }) => {
    test.setTimeout(180_000);
    await openEditorWithTwoFiles(page);
    await makeAnEdit(page);

    await page.getByRole("button", { name: "Back to all tools" }).click();
    await expect(page.locator(".tool-panel__tool-layer")).toHaveCount(0);
    await expect(page.getByTestId("unsaved-discard")).toBeHidden();

    await page
      .locator('[data-tour="tool-button-pdfTextEditor"]')
      .first()
      .click();
    await expect(editedRun(page)).toBeVisible({ timeout: 60_000 });
  });
});
