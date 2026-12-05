import { test, expect } from "@editor/tests/helpers/stub-test-base";
import { toggleViewerPanel } from "@editor/tests/helpers/ui-helpers";
import path from "path";

/**
 * Verifies the "Add bookmark" button on the viewer's bookmark sidebar: it opens an
 * inline form (title + page, defaulting to the current page) inside the sidebar, so
 * the user never leaves the viewer.
 *
 * Backend-free spec.
 */

const SAMPLE_PDF = path.join(
  import.meta.dirname,
  "../test-fixtures/sample.pdf",
);

async function openViewerWithSample(page: import("@playwright/test").Page) {
  // Not /read: reading collapses the workbench bar these sidebars are toggled from.
  await page.goto("/");
  await page.waitForLoadState("domcontentloaded");
  await page
    .locator('[data-testid="file-input"]')
    .first()
    .setInputFiles(SAMPLE_PDF);
  await expect(page.getByText(/\/\s*1/).first()).toBeVisible({
    timeout: 30_000,
  });
}

test.describe("Viewer sidebar: Add bookmark button", () => {
  test("Bookmark sidebar Add button opens an inline form (no navigation away from viewer)", async ({
    page,
  }) => {
    await openViewerWithSample(page);

    const initialUrl = page.url();

    await toggleViewerPanel(page, "Bookmarks");

    await expect(page.getByText(/^Bookmarks$/i).first()).toBeVisible({
      timeout: 10_000,
    });

    const addBtn = page.getByRole("button", { name: /^Add bookmark$/i });
    await expect(addBtn).toBeVisible({ timeout: 15_000 });

    await addBtn.click();

    // Inline form appears (title + page inputs + Save/Cancel) - the
    // form is identifiable by its data-testid so we don't depend on
    // matching label text fragility.
    const form = page.locator('[data-testid="bookmark-add-form"]');
    await expect(form).toBeVisible({ timeout: 10_000 });
    await expect(
      form.getByRole("textbox", { name: /Bookmark title/i }),
    ).toBeVisible();
    await expect(form.getByRole("button", { name: /^Save$/i })).toBeVisible();
    await expect(form.getByRole("button", { name: /^Cancel$/i })).toBeVisible();

    // Crucially, the URL did NOT change to the tool route - user stays
    // in the viewer.
    expect(page.url()).toBe(initialUrl);

    // Cancel closes the form (no backend hit)
    await form.getByRole("button", { name: /^Cancel$/i }).click();
    await expect(form).not.toBeVisible({ timeout: 5_000 });
  });

  test("Bookmark Save closes the form and stays in viewer", async ({
    page,
  }) => {
    await openViewerWithSample(page);
    const viewerUrl = page.url();

    await toggleViewerPanel(page, "Bookmarks");
    await page.getByRole("button", { name: /^Add bookmark$/i }).click();

    const form = page.locator('[data-testid="bookmark-add-form"]');
    await expect(form).toBeVisible({ timeout: 10_000 });

    await form
      .getByRole("textbox", { name: /Bookmark title/i })
      .fill("Stub bookmark");
    await form.getByRole("button", { name: /^Save$/i }).click();

    // Form closes on success, viewer URL unchanged (no tool nav).
    await expect(form).not.toBeVisible({ timeout: 10_000 });
    expect(page.url()).toBe(viewerUrl);
  });

  test("Each sidebar header has a close (X) button that dismisses it", async ({
    page,
  }) => {
    await openViewerWithSample(page);

    // Visibility of the close button itself is the stable signal:
    // it's rendered only when the sidebar is mounted.
    //
    // Mantine 8 ActionIcon has a known pointer-event sequence quirk
    // where Playwright's synthesized click() can leave the button in
    // mantine-active without firing the React onClick handler. We
    // sidestep it by dispatching mousedown + mouseup + click explicitly,
    // which mirrors a real user's pointer interaction in browser.
    const closeViaButton = async (name: RegExp) => {
      const btn = page.getByRole("button", { name });
      await expect(btn).toBeVisible({ timeout: 10_000 });
      await btn.dispatchEvent("mousedown");
      await btn.dispatchEvent("mouseup");
      await btn.dispatchEvent("click");
      await expect(btn).not.toBeVisible({ timeout: 5_000 });
    };

    // Bookmark sidebar
    await toggleViewerPanel(page, "Bookmarks");
    await closeViaButton(/Close bookmarks sidebar/i);

    // Attachment sidebar
    await toggleViewerPanel(page, "Attachments");
    await closeViaButton(/Close attachments sidebar/i);

    // Thumbnail sidebar
    await toggleViewerPanel(page, "Pages");
    await closeViaButton(/Close thumbnails sidebar/i);
  });
});
