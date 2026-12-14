import { test, expect } from "@editor/tests/helpers/stub-test-base";
import path from "node:path";

const SAMPLE = path.join(import.meta.dirname, "../test-fixtures/sample.pdf");

test("both panels retract and, on a narrow window, cover the page", async ({
  page,
}) => {
  await page.goto("/editor", { waitUntil: "domcontentloaded" });
  await page.getByTestId("file-input").first().setInputFiles(SAMPLE);
  const pdfPage = page.locator('[data-page-index="0"]').first();
  await expect(pdfPage).toBeVisible();
  const left = page.getByTestId("reader-left-panel");
  const tools = page.locator('[data-sidebar="tool-panel"]');
  const hide = page.getByRole("button", { name: "Hide panel" });
  const show = page.getByRole("button", { name: "Show panel" });

  await page.setViewportSize({ width: 900, height: 700 });
  await expect(left).toHaveCSS("position", "absolute");
  await expect(tools).toHaveCSS("position", "absolute");

  await hide.last().click();
  await hide.first().click();
  await expect(left).toBeHidden();
  await expect(tools).toHaveCSS("width", "32px");
  await expect(show).toHaveCount(2);

  await show.first().click();
  await show.click();
  await expect(left).toBeVisible();
  await expect(hide).toHaveCount(2);

  await page.setViewportSize({ width: 1400, height: 800 });
  await expect(tools).toHaveCSS("position", "relative");
});
