import { test, expect } from "@editor/tests/helpers/stub-test-base";
import path from "node:path";
import fs from "node:fs";
import { PDFDocument } from "@cantoo/pdf-lib";

const fixture = path.join(
  import.meta.dirname,
  "../test-fixtures/owner-only-restricted.pdf",
);
const sample = fs.readFileSync(
  path.join(import.meta.dirname, "../test-fixtures/sample.pdf"),
);

for (const entry of ["opening dialog", "Remove Password tool"]) {
  test(`${entry} makes an unprotected copy after local authentication`, async ({
    page,
  }) => {
    const original = await PDFDocument.load(sample);
    original.encrypt({
      userPassword: "local-reader",
      ownerPassword: "local-owner",
      permissions: { printing: false },
    });
    await page.goto(
      entry === "opening dialog" ? "/editor" : "/remove-password",
    );
    await page.getByTestId("file-input").setInputFiles({
      name: "protected.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from(await original.save()),
    });
    const opening = page.getByRole("dialog", { name: /^Open PDF/ });
    await opening
      .getByLabel("Password to open", { exact: true })
      .fill("local-reader");
    if (entry === "opening dialog") {
      await opening
        .getByRole("button", { name: "Remove Password", exact: true })
        .click();
    } else {
      await opening
        .getByRole("button", { name: "Open PDF", exact: true })
        .click();
      await expect(opening).toBeHidden();
      await page
        .getByLabel("Password to open", { exact: true })
        .fill("local-reader");
      await page
        .getByRole("button", { name: /^Remove Password(?: \(this file\))?$/ })
        .click();
    }
    const verification = page.getByRole("dialog", {
      name: "Enter permissions password",
      exact: true,
    });
    await expect(
      verification.getByText(/no passwords or restrictions/),
    ).toBeVisible();
    await verification
      .getByLabel("Permissions password", { exact: true })
      .fill("local-owner");
    await verification
      .getByRole("button", { name: "Continue", exact: true })
      .click();
    await expect(verification).toBeHidden();
    // The open dialog adds a copy beside the source; the tool replaces the file.
    if (entry === "opening dialog")
      await expect(
        page
          .locator(".file-sidebar-file-item")
          .filter({ hasText: "protected_password_removed.pdf" }),
      ).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("Protected PDF", { exact: true })).toHaveCount(
      0,
      { timeout: 30_000 },
    );
  });
}

for (const { name, route } of [
  { name: "Remove Password", route: "/remove-password" },
  { name: "Change Permissions", route: "/change-permissions" },
]) {
  test(`Manage protection opens ${name} from All Tools`, async ({ page }) => {
    await page.goto("/rotate");
    await page.getByTestId("file-input").setInputFiles(fixture);
    await expect(
      page.getByRole("button", { name: "Manage protection", exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Back to all tools", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "Search tools", exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Manage protection", exact: true })
      .click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name, exact: true })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page).toHaveURL(route);
    await expect(page.getByTestId("tool-file-list")).toContainText(
      "owner-only-restricted.pdf",
    );
    await expect(
      page.getByRole("button", { name: "Back to all tools", exact: true }),
    ).toBeVisible();
  });
}

test("unsupported tools keep the explanation in a tooltip and offer Remove Password", async ({
  page,
}) => {
  await page.goto("/split");
  await page.getByTestId("file-input").setInputFiles(fixture);
  const notice = page.getByTestId("tool-file-list");
  await expect(notice.getByRole("status")).toHaveCount(0);
  await notice.getByRole("button", { name: /Why .* is unavailable/ }).hover();
  await expect(page.getByRole("tooltip")).toHaveText(
    "This tool doesn't support encrypted PDFs. Remove the password first.",
  );
  await notice.getByText("owner-only-restricted.pdf", { exact: true }).click();
  await expect(page.getByRole("tooltip")).toBeHidden();
  await expect(
    notice.getByRole("button", { name: "Remove Password" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", {
      name: "Enter permissions password",
      exact: true,
    }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Manage protection", exact: true })
    .click();
  await page
    .getByRole("button", {
      name: "Verify permissions for this session",
      exact: true,
    })
    .click();
  await page
    .getByLabel("Permissions password", { exact: true })
    .fill("owner-test-password");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(
    page
      .getByText("Permissions unlocked for this session", { exact: true })
      .first(),
  ).toBeVisible();
  await expect(
    notice.getByRole("button", { name: /Why .* is unavailable/ }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Manage protection", exact: true })
    .click();
  await expect(
    page.getByRole("button", {
      name: "Create an unprotected copy",
      exact: true,
    }),
  ).toBeVisible();
});
