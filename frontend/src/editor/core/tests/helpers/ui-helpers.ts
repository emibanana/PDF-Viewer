import fs from "node:fs";
import { expect, type Page, type Locator } from "@playwright/test";

const MANTINE_MODAL_OVERLAY = ".mantine-Modal-overlay";

/** Opens Recents through in-app navigation, preserving the current workspace. */
export async function openRecents(page: Page): Promise<void> {
  await page
    .getByRole("navigation", { name: /Quick navigation/i })
    .getByRole("button", { name: /^File library$/i })
    .click();
  await page
    .getByRole("navigation", { name: "File sources", exact: true })
    .getByRole("button", { name: "Recents", exact: true })
    .click();
  await expect(page).toHaveURL(/\/files\?view=recent$/);
}

/**
 * Installs file-chooser interception for every browser; specs supply files via setInputFiles().
 * A listener is required even for hidden-input clicks, or Firefox/WebKit open a real OS dialog.
 * Stub and live fixtures install this once per page.
 */
export function suppressNativeFilePicker(page: Page): void {
  page.on("filechooser", () => {});
}

export async function waitForModalOpen(
  page: Page,
  timeout = 5_000,
): Promise<void> {
  await page.waitForSelector(MANTINE_MODAL_OVERLAY, {
    state: "visible",
    timeout,
  });
}

export async function waitForModalClose(
  page: Page,
  timeout = 10_000,
): Promise<void> {
  await page.waitForSelector(MANTINE_MODAL_OVERLAY, {
    state: "hidden",
    timeout,
  });
}

/**
 * Uploads through the sidebar and returns once the app has finished with it:
 * every file stored, and the view switched to wherever an upload lands. Not for
 * encrypted PDFs, whose upload stays open until the unlock prompt is answered.
 */
export async function uploadFiles(
  page: Page,
  filePaths: string | string[],
): Promise<void> {
  const paths = Array.isArray(filePaths) ? filePaths : [filePaths];
  await page.locator('[data-testid="file-input"]').setInputFiles(paths);
  // The pick marks the list busy inside the change event, before setInputFiles
  // returns, so this cannot read the idle state from before the upload. No
  // timeout of its own: under load an upload is slow, not stuck, and the test
  // timeout still ends a real hang.
  await expect(page.locator(".file-sidebar-scroll")).toHaveAttribute(
    "aria-busy",
    "false",
    { timeout: 0 },
  );
}

/** Waits for the open editor to hold edits that Save has yet to commit. */
export async function expectUnsaved(
  page: Page,
  options?: { timeout?: number },
): Promise<void> {
  await expect(saveButton(page)).toHaveAttribute(
    "data-uncommitted",
    "true",
    options,
  );
}

export async function expectSaved(
  page: Page,
  options?: { timeout?: number },
): Promise<void> {
  await expect(saveButton(page)).not.toHaveAttribute(
    "data-uncommitted",
    options,
  );
}

function saveButton(page: Page): Locator {
  return page.getByRole("button", { name: "Save", exact: true }).first();
}

/** Opens a tool's panel beside the viewer without running it. */
export async function openToolPanel(page: Page, tool: string): Promise<void> {
  const button = page.locator(`[data-tour="tool-button-${tool}"]`).first();
  // Retried: a click during the picker's slide-in opens nothing.
  await expect(async () => {
    // An editor left open by an earlier step covers the picker.
    if (!(await button.isVisible())) {
      await page.getByRole("button", { name: "Back to all tools" }).click();
    }
    await button.click({ timeout: 2_000 });
    await expect(page.locator('[data-tour="run-button"]')).toBeVisible({
      timeout: 3_000,
    });
  }).toPass();
}

/** Runs the open tool and waits for its output to replace the viewed file. */
export async function runToolInPlace(page: Page): Promise<void> {
  await page.locator("[data-page-index]").evaluateAll((pages) => {
    for (const node of pages) node.setAttribute("data-outgoing-page", "true");
  });
  await page.locator('[data-tour="run-button"]').click();
  // Page counts and toolbar values can still describe the outgoing document.
  await expect(page.locator("[data-outgoing-page]")).toHaveCount(0, {
    timeout: 30_000,
  });
}

/** Sets Rotate to a half turn, an output whose pages keep their size. */
export async function openHalfTurn(page: Page): Promise<void> {
  await openToolPanel(page, "rotate");
  const clockwise = page.getByRole("button", { name: "Rotate Clockwise" });
  await clockwise.click();
  await clockwise.click();
}

/** The page editor is the Multi-Tool's workbench. */
export async function openMultiTool(page: Page): Promise<void> {
  await page.locator('[data-tour="tool-button-multiTool"]').first().click();
}

/** Leaves upload-induced viewer mode when present, so tool controls can enable. */
export async function switchToEditorIfViewerMode(page: Page): Promise<void> {
  const goToEditor = page.getByRole("button", {
    name: /go to file editor/i,
  });
  // Auto-navigation may detach this button; the caller's run-button assertion checks readiness.
  if (await goToEditor.isVisible({ timeout: 1_000 }).catch(() => false)) {
    await goToEditor.click({ timeout: 5_000 }).catch(() => {});
  }
}

/** Runs the tool and waits for its output review panel; rejects if either stays unavailable. */
export async function runToolAndWaitForReview(
  page: Page,
  opts: { runTimeout?: number; reviewTimeout?: number } = {},
): Promise<void> {
  const { runTimeout = 15_000, reviewTimeout = 60_000 } = opts;
  const runBtn = page.locator('[data-tour="run-button"]');
  await expect(runBtn).toBeEnabled({ timeout: runTimeout });
  await runBtn.click();
  await expect(
    page.locator('[data-testid="review-panel-container"]'),
  ).toBeVisible({ timeout: reviewTimeout });
}

/** The settings page's root. Settings is a route, not a dialog. */
export const SETTINGS_SURFACE = ".settings-page";

/** Opens Settings with the rail's Settings button and returns its root for scoped queries. */
export async function openSettings(
  page: Page,
  section?: string | RegExp,
): Promise<Locator> {
  await page.locator('[data-testid="config-button"]').first().click();
  const surface = page.locator(SETTINGS_SURFACE);
  await expect(surface).toBeVisible({ timeout: 5_000 });
  if (section) {
    await surface
      .locator(".modal-nav-item")
      .filter({ hasText: section })
      .first()
      .click();
    // The URL flips before React commits the section, so wait on the page
    // title rather than on the address bar.
    await expect(surface.locator(".settings-page__title")).toHaveText(section, {
      timeout: 5_000,
    });
  }
  return surface;
}

/** Uses browser Back to leave Settings; section changes replace the current history entry. */
export async function closeSettings(page: Page): Promise<void> {
  const surface = page.locator(SETTINGS_SURFACE);
  // Retry: one back can land on another /settings entry if a spec pushed one.
  await expect(async () => {
    if (await surface.isVisible().catch(() => false)) {
      await page.goBack({ timeout: 2_000 }).catch(() => {});
    }
    await expect(surface).not.toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 12_000 });
}

/**
 * Dismiss the onboarding tour tooltip (`Watch walkthroughs here…`) when it's
 * blocking pointer events on firefox/webkit. No-op when absent.
 */
export async function dismissTourTooltip(page: Page): Promise<void> {
  const closeBtn = page.getByRole("button", { name: /close tooltip/i }).first();
  if (await closeBtn.isVisible({ timeout: 500 }).catch(() => false)) {
    await closeBtn.click();
  }
}

/**
 * The tool picker mounts categories when they come near its viewport, so an
 * offscreen tile or header is not in the DOM yet. Scroll the picker in steps
 * until the target exists, then return it. No-op when it is already mounted.
 */
export async function revealInPicker(
  page: Page,
  target: Locator,
): Promise<Locator> {
  const scroller = page.locator(".tool-picker-scrollable").first();
  for (let step = 0; step < 20 && (await target.count()) === 0; step += 1) {
    await scroller.evaluate((el) => {
      el.scrollTop = Math.min(el.scrollTop + el.clientHeight, el.scrollHeight);
    });
    await page.waitForTimeout(150);
  }
  return target;
}

/** Reveal a tool tile by its tool id, then return it. */
export async function revealPickerTool(
  page: Page,
  toolId: string,
): Promise<Locator> {
  return revealInPicker(
    page,
    page.locator(`[data-tour="tool-button-${toolId}"]`),
  );
}

/** Shows or hides one of the viewer's side panels from its rail button. */
export async function toggleViewerPanel(
  page: Page,
  name: "Pages" | "Bookmarks" | "Comments" | "Attachments",
): Promise<void> {
  await page
    .getByRole("navigation", { name: /Quick navigation/i })
    .getByRole("button", { name, exact: true })
    .click();
}

/** Picks a choice from the viewer's View menu, then puts the menu away. */
export async function choosePageView(page: Page, name: string): Promise<void> {
  await page.getByTestId("viewer-page-view-menu").click();
  await page.getByRole("menuitem", { name, exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menuitem", { name, exact: true })).toBeHidden();
}

/** Whether a View menu choice is ticked, read by opening the menu. */
export async function expectPageViewChecked(
  page: Page,
  name: string,
  checked = true,
): Promise<void> {
  await page.getByTestId("viewer-page-view-menu").click();
  const item = page.getByRole("menuitem", { name, exact: true });
  if (checked) await expect(item).toHaveAttribute("data-checked", "true");
  else await expect(item).not.toHaveAttribute("data-checked");
  await page.keyboard.press("Escape");
  await expect(item).toBeHidden();
}

/** Annotations per page in the file "Save as" writes. */
export async function exportedAnnotationCounts(page: Page): Promise<number[]> {
  const downloadPromise = page.waitForEvent("download", { timeout: 20_000 });
  await page
    .getByRole("button", { name: "Save as", exact: true })
    .first()
    .click();
  const download = await downloadPromise;
  const { PDFDocument } = await import("@cantoo/pdf-lib");
  const exported = await PDFDocument.load(
    fs.readFileSync(await download.path()),
  );
  return exported.getPages().map((entry) => entry.node.Annots()?.size() ?? 0);
}
