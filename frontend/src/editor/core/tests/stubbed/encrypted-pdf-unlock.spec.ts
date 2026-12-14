/**
 * Backend-free coverage for session unlocks and cached preview privacy.
 * PDFium authenticates real encrypted fixtures; server processing is stubbed.
 */

import { test, expect, type Page } from "@playwright/test";
import path from "path";
import fs from "fs";
import { createHash } from "node:crypto";
import { mockAppApis } from "@editor/tests/helpers/api-stubs";
import { suppressNativeFilePicker } from "@editor/tests/helpers/ui-helpers";

const FIXTURES_DIR = path.join(import.meta.dirname, "../test-fixtures");
const ENCRYPTED_PDF = path.join(FIXTURES_DIR, "encrypted.pdf");

async function uploadEncryptedFile(page: Page, filePath: string) {
  await page.locator('[data-testid="file-input"]').setInputFiles(filePath);
}

const MODAL_TITLE = /^Open PDF/;
const PASSWORD_LABEL = "Password to open";
const UNLOCK_BUTTON_TEXT = /^Open PDF$/;

/**
 * Fill the password field and wait until the modal has registered it: the
 * unlock button is disabled while the password is empty, so its becoming enabled
 * proves the value landed in state. Retried because on WebKit the modal can
 * remount mid open-transition and drop a one-shot fill, leaving it disabled.
 */
async function fillPassword(page: Page, password: string): Promise<void> {
  const field = page.getByLabel(PASSWORD_LABEL, { exact: true });
  const unlock = page.getByRole("button", { name: UNLOCK_BUTTON_TEXT });
  await expect(async () => {
    await field.fill(password);
    await expect(unlock).toBeEnabled({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
}

test.describe.configure({ mode: "serial" });

test.describe("Encrypted PDF Unlock Modal", () => {
  test.beforeEach(async ({ page }) => {
    // Raw @playwright/test fixture: install the picker suppression directly so
    // the files-button click is intercepted cross-browser (firefox/webkit
    // otherwise leak the native dialog onto the host and close the page).
    suppressNativeFilePicker(page);
    await mockAppApis(page);

    await page.goto("/?bypassOnboarding=true");
    await page.waitForSelector('[data-testid="file-input"]', {
      state: "attached",
      timeout: 10000,
    });
    const tooltip = page.locator('button:has-text("Close tooltip")');
    if (await tooltip.isVisible({ timeout: 1000 }).catch(() => false)) {
      await tooltip.click();
    }
  });

  test("Viewer Download preserves the original encrypted PDF", async ({
    page,
  }, testInfo) => {
    const source = path.join(FIXTURES_DIR, "encrypted-ten-pages.pdf");

    await uploadEncryptedFile(page, source);
    await fillPassword(page, "james");
    await page.getByRole("button", { name: UNLOCK_BUTTON_TEXT }).click();
    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(page.locator('[data-page-index="0"] img').first()).toBeVisible(
      { timeout: 30_000 },
    );

    const downloadPromise = page.waitForEvent("download");
    await page
      .getByRole("button", { name: "Save as", exact: true })
      .first()
      .click();
    const download = await downloadPromise;
    const destination = testInfo.outputPath("protected-viewer-download.pdf");
    await download.saveAs(destination);
    expect(download.suggestedFilename()).toBe("encrypted-ten-pages.pdf");
    expect(fs.readFileSync(destination)).toEqual(fs.readFileSync(source));
  });

  test("modal renders with title, password input, and action buttons", async ({
    page,
  }) => {
    await uploadEncryptedFile(page, ENCRYPTED_PDF);

    await expect(page.getByRole("heading", { name: MODAL_TITLE })).toBeVisible({
      timeout: 10000,
    });
    await expect(
      page.getByLabel(PASSWORD_LABEL, { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Close", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "More options", exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: UNLOCK_BUTTON_TEXT }),
    ).toBeDisabled();
    await expect(
      page.getByText("Create an unprotected copy", { exact: true }),
    ).toHaveCount(0);
    const details = page.getByRole("button", {
      name: "About session unlocking",
    });
    await details.focus();
    await expect(page.getByRole("tooltip")).toHaveText(
      "Open for this session. The PDF stays protected.",
    );
    await page.getByLabel(PASSWORD_LABEL, { exact: true }).focus();
    await expect(page.getByRole("tooltip")).toBeHidden();
  });

  test("explicit removal of all protection creates a usable copy and retains the protected source", async ({
    page,
  }) => {
    await uploadEncryptedFile(page, ENCRYPTED_PDF);
    await fillPassword(page, "testpass123");
    await page.getByRole("button", { name: UNLOCK_BUTTON_TEXT }).click();
    await page
      .getByRole("button", { name: "Manage protection", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Create an unprotected copy", exact: true })
      .click();
    await expect(
      page.getByText(
        "The copy will have no passwords or restrictions. The original stays protected.",
      ),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Create an unprotected copy", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(page.locator('[data-page-index="0"] img').first()).toBeVisible(
      { timeout: 30_000 },
    );
    // The dialog closes before the copy is stored, so wait for the store.
    const storedRecords = () =>
      page.evaluate(async () => {
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
          const request = indexedDB.open("stirling-pdf-files");
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        const records = await new Promise<
          Array<{
            name: string;
            isEncrypted: boolean;
            data: Blob | ArrayBuffer;
          }>
        >((resolve, reject) => {
          const request = db
            .transaction("files", "readonly")
            .objectStore("files")
            .getAll();
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        db.close();
        return Promise.all(
          records.map(async (record) => {
            const bytes =
              record.data instanceof Blob
                ? await record.data.arrayBuffer()
                : record.data;
            const digest = await crypto.subtle.digest("SHA-256", bytes);
            return {
              name: record.name,
              encrypted: record.isEncrypted,
              hash: Array.from(new Uint8Array(digest), (byte) =>
                byte.toString(16).padStart(2, "0"),
              ).join(""),
            };
          }),
        );
      });
    await expect.poll(storedRecords, { timeout: 30_000 }).toEqual(
      expect.arrayContaining([
        {
          name: "encrypted.pdf",
          encrypted: true,
          hash: createHash("sha256")
            .update(fs.readFileSync(ENCRYPTED_PDF))
            .digest("hex"),
        },
        expect.objectContaining({
          name: "encrypted_unprotected.pdf",
          encrypted: false,
        }),
      ]),
    );
  });

  test("successful unlock removes the modal and shows success alert", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const removalRequests: string[] = [];
    page.on("request", (request) => {
      if (
        /\/security\/remove-(password|pdf-protection|pdf-opening-password)/.test(
          request.url(),
        )
      )
        removalRequests.push(request.url());
    });

    await uploadEncryptedFile(page, ENCRYPTED_PDF);
    await expect(
      page.getByRole("heading", { name: MODAL_TITLE, exact: true }),
    ).toBeVisible({ timeout: 10000 });

    await fillPassword(page, "testpass123");
    await page.getByRole("button", { name: UNLOCK_BUTTON_TEXT }).click();

    await expect(
      page.getByRole("heading", { name: MODAL_TITLE, exact: true }),
    ).toBeHidden({ timeout: 10000 });
    await expect(
      page
        .getByText("Permissions unlocked for this session", { exact: true })
        .first(),
    ).toBeVisible({
      timeout: 5000,
    });
    await expect(page.locator('[data-page-index="0"]').first()).toBeVisible({
      timeout: 45000,
    });
    const renderedPage = page.locator('[data-page-index="0"] img').first();
    await expect(renderedPage).toBeVisible({ timeout: 15000 });
    await expect
      .poll(() =>
        renderedPage.evaluate(
          (element: HTMLImageElement) => element.naturalWidth,
        ),
      )
      .toBeGreaterThan(0);
    expect(removalRequests).toEqual([]);
  });

  test("incorrect password keeps the modal open with an inline error", async ({
    page,
  }) => {
    await uploadEncryptedFile(page, ENCRYPTED_PDF);
    await expect(
      page.getByRole("heading", { name: MODAL_TITLE, exact: true }),
    ).toBeVisible({ timeout: 10000 });

    await fillPassword(page, "wrongpassword");
    await page.getByRole("button", { name: UNLOCK_BUTTON_TEXT }).click();

    await expect(page.getByText("Incorrect password")).toBeVisible({
      timeout: 5000,
    });
    await expect(
      page.getByRole("heading", { name: MODAL_TITLE, exact: true }),
    ).toBeVisible();
  });

  test("unsupported tools show the protected file with details in a tooltip", async ({
    page,
  }) => {
    await page.goto("/split");

    await uploadEncryptedFile(page, ENCRYPTED_PDF);
    await fillPassword(page, "testpass123");
    await page.getByRole("button", { name: UNLOCK_BUTTON_TEXT }).click();
    await expect(
      page.getByRole("heading", { name: MODAL_TITLE, exact: true }),
    ).toBeHidden();
    const notice = page.getByTestId("tool-file-list");
    await expect(notice.getByRole("listitem")).toHaveText("encrypted.pdf");
    await expect(notice.getByText(/Add files to the workbench/)).toHaveCount(0);
    const details = page.getByRole("tooltip").filter({
      hasText:
        "This tool doesn't support encrypted PDFs. Remove the password first.",
    });
    // Retried: the panel is still sliding in, and a moved target drops the hover.
    await expect(async () => {
      await page.mouse.move(0, 0);
      await notice
        .getByRole("button", { name: "Why encrypted.pdf is unavailable" })
        .hover();
      await expect(details).toBeVisible({ timeout: 2_000 });
    }).toPass();
    await notice.getByText("encrypted.pdf", { exact: true }).click();
    await expect(details).toBeHidden();
    const removePassword = notice.getByRole("button", {
      name: "Remove Password",
    });
    await removePassword.hover();
    await expect(page.getByRole("tooltip")).toHaveText(
      "Open Remove Password to choose which passwords to remove.",
    );
    await removePassword.click();
    await expect(page).toHaveURL(/\/remove-password$/);
    await expect(page.getByTestId("tool-file-list")).toContainText(
      "encrypted.pdf",
    );
    await expect(
      page.getByLabel("Password to open", { exact: true }),
    ).toBeVisible();
  });

  test("pressing Enter in the password field triggers unlock", async ({
    page,
  }) => {
    await uploadEncryptedFile(page, ENCRYPTED_PDF);
    await expect(
      page.getByRole("heading", { name: MODAL_TITLE, exact: true }),
    ).toBeVisible({ timeout: 10000 });

    await fillPassword(page, "testpass123");
    await page.getByLabel(PASSWORD_LABEL, { exact: true }).press("Enter");

    await expect(
      page.getByRole("heading", { name: MODAL_TITLE, exact: true }),
    ).toBeHidden({ timeout: 10000 });
  });

  test("multi-file unlock-all closes the modal after one password entry", async ({
    page,
  }) => {
    // `files-button`'s native picker is mocked globally; click it, then set
    // the files on the hidden input directly.
    await page.locator('[data-testid="file-input"]').setInputFiles([
      {
        name: "encrypted-a.pdf",
        mimeType: "application/pdf",
        buffer: fs.readFileSync(ENCRYPTED_PDF),
      },
      {
        name: "encrypted-b.pdf",
        mimeType: "application/pdf",
        buffer: fs.readFileSync(ENCRYPTED_PDF),
      },
    ]);

    await expect(
      page.getByRole("heading", { name: MODAL_TITLE, exact: true }),
    ).toBeVisible({ timeout: 15000 });
    // The "Use for all" affordance only appears once BOTH files have been
    // detected as encrypted. PDF.js encryption probing runs per-file and
    // can lag the modal opening (which fires as soon as the first file
    // surfaces a password prompt). A 10s timeout was occasionally too tight
    // on heavily-loaded CI runners - bump to 20s.
    const unlockAllBtn = page.getByRole("button", { name: /Use for all/ });
    await expect(unlockAllBtn).toBeVisible({ timeout: 20000 });

    await fillPassword(page, "testpass123");
    await unlockAllBtn.click();

    await expect(
      page.getByRole("heading", { name: MODAL_TITLE, exact: true }),
    ).toBeHidden({ timeout: 15000 });
  });
});
