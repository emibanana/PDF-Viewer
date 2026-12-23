import path from "path";
import { test, expect } from "@editor/tests/helpers/stub-test-base";
import { openInTextEditor } from "@editor/tests/helpers/pdf-text-editor";

const TWO_COLUMN_PDF = path.join(
  import.meta.dirname,
  "../test-fixtures/two-column-sample.pdf",
);

// The page is stretched for a moment after a zoom, and settling it repaints
// the very text the press lands on.
test("a click before the zoom has settled still puts the caret in the text", async ({
  page,
}) => {
  await openInTextEditor(page, TWO_COLUMN_PDF);
  const run = page
    .locator('[data-testid^="pdf-editor-run-p0-"]')
    .filter({ hasText: "Northern" });
  const layer = page.getByTestId("pdf-editor-page-0").locator("xpath=..");

  const zoom = page.getByTestId("viewer-zoom-input").first();
  await zoom.fill("170");
  await zoom.press("Enter");
  await expect(layer).toHaveAttribute("style", /scale\(/);
  const box = await run.evaluate((el) => {
    const { x, y } = el.getBoundingClientRect();
    return { x, y };
  });
  await page.mouse.click(box.x + 60, box.y + 8);

  await expect(run).toBeFocused();
  await page.keyboard.type("XYZ");
  await expect(page.getByTestId("pdf-editor-page-0")).toContainText(
    /North\w*XYZ/,
  );
});
