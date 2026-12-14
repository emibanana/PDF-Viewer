import path from "path";
import { test, expect } from "@editor/tests/helpers/stub-test-base";

const SAMPLE_PDF = path.join(
  import.meta.dirname,
  "../test-fixtures/sample.pdf",
);

test("search opens from the rail while reading and finds matches", async ({
  page,
}) => {
  await page.goto("/reader");
  await page
    .locator('[data-testid="file-input"]')
    .first()
    .setInputFiles(SAMPLE_PDF);
  await expect(page.getByText(/\/\s*1/).first()).toBeVisible({
    timeout: 30_000,
  });
  await expect(page).toHaveURL(/\/reader/);

  await page
    .getByRole("navigation", { name: /Quick navigation/i })
    .getByRole("button", { name: "Search", exact: true })
    .click();
  const field = page.getByPlaceholder("Search", { exact: true });
  await expect(field).toBeVisible();
  await field.fill("document");
  await field.press("Enter");
  await expect(page.getByText("2 hits in 1 files")).toBeVisible({
    timeout: 10_000,
  });
});
