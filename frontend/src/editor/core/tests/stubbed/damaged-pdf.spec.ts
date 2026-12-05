import path from "node:path";
import { test, expect } from "@editor/tests/helpers/stub-test-base";

const damaged = path.join(
  import.meta.dirname,
  "../test-fixtures/damaged-header.pdf",
);

test("a damaged PDF is labelled and offers no repair", async ({ page }) => {
  await page.getByTestId("file-input").setInputFiles(damaged);

  await expect(
    page.getByRole("alert").filter({ hasText: /damaged/ }),
  ).toBeVisible();
  await expect(page.getByText("Damaged", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Repair", exact: true }),
  ).toHaveCount(0);
});
