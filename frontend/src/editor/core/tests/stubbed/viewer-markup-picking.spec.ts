import { PDFDocument, PDFName, PDFString } from "@cantoo/pdf-lib";
import type { Page } from "@playwright/test";
import { test, expect } from "@editor/tests/helpers/stub-test-base";

const PAGE = { width: 800, height: 600 };
type Point = readonly [number, number];

/** A bent line, then drawn above it a filled area that crosses it and one inside its bounding box. */
async function markupPdf(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([PAGE.width, PAGE.height]);
  const { context } = doc;
  const annot = (name: string, body: Record<string, unknown>) =>
    context.register(
      context.obj({
        Type: "Annot",
        C: [0.9, 0.2, 0],
        BS: { W: 4, S: "S" },
        F: 4,
        NM: PDFString.of(name),
        ...body,
      } as never),
    );
  const area = (name: string, x: number, y: number, size: number) =>
    annot(name, {
      Subtype: "Polygon",
      Rect: [x, y, x + size, y + size],
      Vertices: [x, y, x + size, y, x + size, y + size, x, y + size],
      IC: [0.6, 0.8, 1],
    });
  page.node.set(
    PDFName.of("Annots"),
    context.obj([
      annot("line", {
        Subtype: "PolyLine",
        Rect: [90, 90, 710, 510],
        Vertices: [100, 100, 100, 500, 700, 500],
      }),
      area("crossing", 60, 250, 80),
      area("boxed", 400, 200, 80),
    ]),
  );
  return Buffer.from(await doc.save());
}

const selectedShape = (page: Page) =>
  page.locator("[data-no-interaction]:has(.markup-node) > div:first-child");

async function openMarkups(page: Page) {
  await page.goto("/");
  await page
    .locator('[data-testid="file-input"], [data-testid="landing-file-input"]')
    .first()
    .setInputFiles({
      name: "markups.pdf",
      mimeType: "application/pdf",
      buffer: await markupPdf(),
    });
  const sheet = page.locator('[data-page-index="0"]').first();
  await expect(sheet.locator("[data-no-interaction]")).toHaveCount(3, {
    timeout: 30_000,
  });
  /** Screen position of a point given in PDF space. */
  return async ([x, y]: Point): Promise<[number, number]> => {
    const box = (await sheet.boundingBox())!;
    return [
      box.x + (x / PAGE.width) * box.width,
      box.y + (1 - y / PAGE.height) * box.height,
    ];
  };
}

const cursorAt = (page: Page, at: Point) =>
  page.evaluate(
    ([x, y]) => getComputedStyle(document.elementFromPoint(x, y)!).cursor,
    at,
  );

test("a selected line is moved by the line itself, even under another markup", async ({
  page,
}) => {
  const at = await openMarkups(page);
  const onLine = await at([300, 500]);
  await page.mouse.move(...onLine);
  await expect.poll(() => cursorAt(page, onLine)).toBe("pointer");

  await page.mouse.click(...onLine);
  await expect(page.locator(".markup-node--vertex")).toHaveCount(3);
  const before = (await selectedShape(page).boundingBox())!;

  const crossed = await at([100, 290]);
  await page.mouse.move(...crossed);
  await expect.poll(() => cursorAt(page, crossed)).toBe("move");
  await page.mouse.down();
  await page.mouse.move(crossed[0] + 20, crossed[1] + 10, { steps: 5 });
  await page.mouse.move(crossed[0] + 40, crossed[1] + 20, { steps: 5 });
  await page.mouse.up();

  await expect(page.locator(".markup-node--vertex")).toHaveCount(3);
  await expect
    .poll(async () => (await selectedShape(page).boundingBox())!.x - before.x)
    .toBeCloseTo(40, 0);
});

test("the box around a selected line does not cover what is inside it", async ({
  page,
}) => {
  const at = await openMarkups(page);
  await page.mouse.click(...(await at([300, 500])));
  await expect(page.locator(".markup-node--vertex")).toHaveCount(3);

  const inside = await at([440, 240]);
  await page.mouse.move(...inside);
  await expect.poll(() => cursorAt(page, inside)).toBe("pointer");
  await page.mouse.click(...inside);
  await expect(page.locator(".markup-node--vertex")).toHaveCount(4);

  await page.mouse.click(...(await at([600, 300])));
  await expect(page.locator(".markup-node")).toHaveCount(0);
});

test("the toolbar's list button opens and closes the Markups List", async ({
  page,
}) => {
  const at = await openMarkups(page);
  await page.mouse.click(...(await at([300, 500])));
  const menu = page.locator("[data-annotation-selection-menu]");
  const list = page.getByTestId("markups-bottom-dock");
  await menu.getByRole("button", { name: "Show in Markups List" }).click();
  await expect(list).toBeVisible();
  await menu.getByRole("button", { name: "Close Markups List" }).click();
  await expect(list).toHaveCount(0);
});
