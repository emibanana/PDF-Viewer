import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { PDFDocument, StandardFonts } from "@cantoo/pdf-lib";

import { test, expect } from "@editor/tests/helpers/stub-test-base";
import {
  uploadFiles,
  dismissTourTooltip,
  openMultiTool,
} from "@editor/tests/helpers/ui-helpers";

// 4 portrait pages whose intrinsic /Rotate is 0, 90, 270, 180.
const ROTATED_PDF = path.join(
  import.meta.dirname,
  "../test-fixtures/rotated-pages.pdf",
);

test.use({ autoGoto: false });

/** The lane of one track, addressed by the file it saves back to. */
function track(page: import("@playwright/test").Page, name: string) {
  return page.locator(`section[aria-label="${name}"]`);
}

/**
 * Rotations as the editor is displaying them. Thumbnails load lazily, so this
 * waits for the images before reading: an empty list means "not loaded yet",
 * not "no rotation".
 */
async function readRotations(
  lane: import("@playwright/test").Locator,
  expectedCount: number,
) {
  const imgs = lane.locator("[data-page-id] img[data-original-rotation]");
  await expect(imgs).toHaveCount(expectedCount, { timeout: 60_000 });
  return imgs.evaluateAll((nodes) =>
    nodes.map((node) => Number(node.getAttribute("data-original-rotation"))),
  );
}

/**
 * Presses on one tile and drags to a fraction across another, without
 * releasing. dnd-kit's PointerSensor needs a real pointer sequence past its
 * activation distance, and the intermediate moves let it measure the target.
 */
async function dragPageOver(
  page: import("@playwright/test").Page,
  from: import("@playwright/test").Locator,
  to: import("@playwright/test").Locator,
  fractionAcross = 0.25,
) {
  const source = await from.boundingBox();
  const target = await to.boundingBox();
  if (!source || !target) throw new Error("drag endpoints are not laid out");

  await page.mouse.move(
    source.x + source.width / 2,
    source.y + source.height / 2,
  );
  await page.mouse.down();
  const dropX = target.x + target.width * fractionAcross;
  const dropY = target.y + target.height / 2;
  for (const step of [0.2, 0.5, 0.8, 1]) {
    await page.mouse.move(
      source.x + (dropX - source.x) * step,
      source.y + (dropY - source.y) * step,
      { steps: 8 },
    );
  }
}

/**
 * The file the viewer is showing, per the sidebar's "viewed" row marker. Note
 * `.selected` is workbench selection, which is a different thing.
 */
function viewerActiveFile(page: import("@playwright/test").Page) {
  return page.locator(".file-sidebar-file-item.viewed .file-sidebar-file-name");
}

/** The tile the insertion line is currently drawn against. */
function dropTarget(page: import("@playwright/test").Page) {
  return page.locator("[data-page-id][data-drop-before]");
}

/**
 * Releases once the insertion line shows the drop landing beside `to`: the drop
 * resolves against dnd-kit's hovered target, which can trail the last pointer
 * move, so releasing at once can land a slot short. Past the midpoint, `to` must
 * be the last page of its track.
 */
async function dragPageOnto(
  page: import("@playwright/test").Page,
  from: import("@playwright/test").Locator,
  to: import("@playwright/test").Locator,
  fractionAcross = 0.25,
) {
  await dragPageOver(page, from, to, fractionAcross);
  await expect(to).toHaveAttribute(
    fractionAcross < 0.5 ? "data-drop-before" : "data-drop-after-last",
    "true",
  );
  await page.mouse.up();
}

/** Drops `from` into the empty gap between two adjacent tiles, over neither. */
async function dragPageIntoGap(
  page: import("@playwright/test").Page,
  from: import("@playwright/test").Locator,
  leftTile: import("@playwright/test").Locator,
  rightTile: import("@playwright/test").Locator,
) {
  const source = await from.boundingBox();
  const left = await leftTile.boundingBox();
  const right = await rightTile.boundingBox();
  if (!source || !left || !right)
    throw new Error("drag endpoints are not laid out");
  const gapX = (left.x + left.width + right.x) / 2;
  const gapY = left.y + left.height / 2;
  await page.mouse.move(
    source.x + source.width / 2,
    source.y + source.height / 2,
  );
  await page.mouse.down();
  for (const step of [0.2, 0.5, 0.8, 1]) {
    await page.mouse.move(
      source.x + (gapX - source.x) * step,
      source.y + (gapY - source.y) * step,
      { steps: 8 },
    );
  }
  await expect(rightTile).toHaveAttribute("data-drop-before", "true");
  await page.mouse.up();
}

async function openPageEditor(page: import("@playwright/test").Page) {
  await page.goto("/editor", {
    waitUntil: "domcontentloaded",
    timeout: 120_000,
  });
  await uploadFiles(page, ROTATED_PDF);
  await dismissTourTooltip(page);
  await openMultiTool(page);
  await expect(page.getByTestId("page-tracks")).toBeVisible({
    timeout: 30_000,
  });
  // Each file's pages load separately, and select-all or typed page numbers
  // reach only the pages already there.
  await expect(
    track(page, "rotated-pages.pdf").locator("[data-page-id]"),
  ).toHaveCount(4, { timeout: 30_000 });
}

test.describe("Page Editor tracks", () => {
  test("rotating and deleting are held in memory until save, then versioned", async ({
    page,
  }) => {
    await openPageEditor(page);
    const rotated = track(page, "rotated-pages.pdf");
    await expect(rotated.locator("[data-page-id]")).toHaveCount(4, {
      timeout: 30_000,
    });

    // Rotate page 3 right: 270 + 90 lands on 0, the case a save must not drop.
    const third = rotated.locator("[data-page-id]").nth(2);
    await third.hover();
    await third.getByRole("button", { name: "Rotate right" }).click();
    await expect(third.locator("img[data-original-rotation]")).toHaveAttribute(
      "data-original-rotation",
      "0",
    );

    // Delete the last page. Nothing is written yet, so the track just shrinks.
    const fourth = rotated.locator("[data-page-id]").nth(3);
    await fourth.hover();
    await fourth.getByRole("button", { name: "Delete page" }).click();
    await expect(rotated.locator("[data-page-id]")).toHaveCount(3);
    await expect(rotated).toContainText("edited");

    // Undo restores it; redo takes it away again.
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(rotated.locator("[data-page-id]")).toHaveCount(4);
    await page.getByRole("button", { name: "Redo" }).click();
    await expect(rotated.locator("[data-page-id]")).toHaveCount(3);

    await page.getByRole("button", { name: "Save", exact: true }).click();

    // The save landed as version 2 of the same file, with nothing pending.
    const saved = track(page, "rotated-pages.pdf");
    await expect(saved).toContainText("v2", { timeout: 90_000 });
    await expect(saved).not.toContainText("edited");
    await expect(saved.locator("[data-page-id]")).toHaveCount(3);

    // The rebuilt track reads its rotations back out of the saved PDF, so this
    // proves the bytes carry the absolute rotation the editor was showing,
    // including page 3's 270 + 90 = 0, which a relative write would drop.
    expect(await readRotations(saved, 3)).toEqual([0, 90, 0]);
  });

  test("dragging within a track reorders only that track", async ({ page }) => {
    await openPageEditor(page);
    const rotated = track(page, "rotated-pages.pdf");
    expect(await readRotations(rotated, 4)).toEqual([0, 90, 270, 180]);

    // Move the last page (180) to the front.
    await dragPageOnto(
      page,
      rotated.locator("[data-page-id]").nth(3),
      rotated.locator("[data-page-id]").first(),
    );

    await expect(rotated.locator("[data-page-id]")).toHaveCount(4);
    expect(await readRotations(rotated, 4)).toEqual([180, 0, 90, 270]);
  });

  test("a page dropped in the gap between pages lands between them", async ({
    page,
  }) => {
    await openPageEditor(page);
    const rotated = track(page, "rotated-pages.pdf");
    expect(await readRotations(rotated, 4)).toEqual([0, 90, 270, 180]);

    // Drop the last page into the gap between the first two, over neither tile.
    const tiles = rotated.locator("[data-page-id]");
    await dragPageIntoGap(page, tiles.nth(3), tiles.nth(0), tiles.nth(1));

    await expect(rotated.locator("[data-page-id]")).toHaveCount(4);
    expect(await readRotations(rotated, 4)).toEqual([0, 180, 90, 270]);
  });

  test("leaving with pending edits commits them without asking", async ({
    page,
  }) => {
    await openPageEditor(page);
    const rotated = track(page, "rotated-pages.pdf");
    await expect(rotated.locator("[data-page-id]")).toHaveCount(4, {
      timeout: 30_000,
    });

    const last = rotated.locator("[data-page-id]").nth(3);
    await last.hover();
    await last.getByRole("button", { name: "Delete page" }).click();
    await expect(rotated.locator("[data-page-id]")).toHaveCount(3);

    await page.locator('[data-tour="tool-button-rotate"]').first().click();

    await expect(page).toHaveURL(/\/rotate$/, { timeout: 90_000 });
    await expect(
      page.getByRole("heading", { name: "Unsaved Changes" }),
    ).toBeHidden();

    // Back in the editor, the delete is now version 2 rather than pending.
    await page.getByRole("button", { name: "Back to all tools" }).click();
    await openMultiTool(page);
    const saved = track(page, "rotated-pages.pdf");
    await expect(saved).toContainText("v2", { timeout: 90_000 });
    await expect(saved.locator("[data-page-id]")).toHaveCount(3);
    await expect(saved).not.toContainText("edited");
  });

  test("download writes out the pending edits without saving them", async ({
    page,
  }) => {
    await openPageEditor(page);
    const rotated = track(page, "rotated-pages.pdf");
    await expect(rotated.locator("[data-page-id]")).toHaveCount(4, {
      timeout: 30_000,
    });
    const last = rotated.locator("[data-page-id]").nth(3);
    await last.hover();
    await last.getByRole("button", { name: "Delete page" }).click();
    await expect(rotated.locator("[data-page-id]")).toHaveCount(3);

    const download = page.waitForEvent("download", { timeout: 30_000 });
    await page.getByRole("button", { name: "Save as", exact: true }).click();
    const edited = await download;
    expect(edited.suggestedFilename()).toBe("rotated-pages.pdf");
    const target = path.join(
      fs.mkdtempSync(path.join(os.tmpdir(), "page-tracks-")),
      "rotated-pages.pdf",
    );
    await edited.saveAs(target);
    const pdf = await PDFDocument.load(fs.readFileSync(target));
    expect(pdf.getPageCount()).toBe(3);

    // Downloading is not saving: the edit is still pending on version 1.
    await expect(rotated).toContainText("edited");
    await expect(rotated).not.toContainText("v2");
  });

  test("close asks first, and offers save or discard when edits are pending", async ({
    page,
  }) => {
    await openPageEditor(page);
    const rotated = track(page, "rotated-pages.pdf");
    await expect(rotated.locator("[data-page-id]")).toHaveCount(4, {
      timeout: 30_000,
    });
    const closeAll = page
      .locator(".workbench-bar")
      .getByRole("button", { name: "Close All Files" });
    const dialog = page.getByRole("dialog");

    await closeAll.click();
    await expect(dialog).toContainText(
      "Are you sure you want to close all files?",
    );
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toHaveCount(0);

    const last = rotated.locator("[data-page-id]").nth(3);
    await last.hover();
    await last.getByRole("button", { name: "Delete page" }).click();
    await closeAll.click();
    await expect(dialog).toContainText("This file has unsaved changes.");
    await expect(dialog).toContainText("rotated-pages.pdf");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(rotated.locator("[data-page-id]")).toHaveCount(3);
    await expect(rotated).toContainText("edited");

    await closeAll.click();
    await dialog
      .getByRole("button", { name: "Discard changes and close" })
      .click();
    await expect(rotated).toHaveCount(0, { timeout: 30_000 });
  });

  test("selecting a track from its header lets the bar act on just its pages", async ({
    page,
  }) => {
    await openPageEditor(page);
    const rotated = track(page, "rotated-pages.pdf");
    await expect(rotated.locator("[data-page-id]")).toHaveCount(4, {
      timeout: 30_000,
    });

    const header = rotated.locator("header");
    await header
      .getByRole("button", { name: "Select All", exact: true })
      .click();
    // Like the bar's, the track's toggle names what the next click does.
    await expect(
      header.getByRole("button", { name: "Deselect All", exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Delete selected pages" }).click();

    await expect(rotated.locator("[data-page-id]")).toHaveCount(0);
  });

  test("a track's close button confirms, and offers save when that file has edits", async ({
    page,
  }) => {
    await openPageEditor(page);
    const rotated = track(page, "rotated-pages.pdf");
    await expect(rotated.locator("[data-page-id]")).toHaveCount(4, {
      timeout: 30_000,
    });
    const closeOf = (lane: import("@playwright/test").Locator) =>
      lane.locator("header").getByRole("button", { name: "Close file" });
    const dialog = page.getByRole("dialog");

    const last = rotated.locator("[data-page-id]").nth(3);
    await last.hover();
    await last.getByRole("button", { name: "Delete page" }).click();

    await closeOf(rotated).click();
    await expect(dialog).toContainText("This file has unsaved changes.");
    await dialog.getByRole("button", { name: "Save and close" }).click();
    await expect(rotated).toHaveCount(0, { timeout: 90_000 });
    await expect(page.locator("[data-track-file-id]")).toHaveCount(0);
  });

  test("a page's move buttons shift it one place within its track", async ({
    page,
  }) => {
    await openPageEditor(page);
    const rotated = track(page, "rotated-pages.pdf");
    expect(await readRotations(rotated, 4)).toEqual([0, 90, 270, 180]);

    const first = rotated.locator("[data-page-id]").first();
    await first.hover();
    // Only the directions a page can actually move are offered.
    await expect(first.getByRole("button", { name: "Move left" })).toHaveCount(
      0,
    );
    await first.getByRole("button", { name: "Move right" }).click();
    expect(await readRotations(rotated, 4)).toEqual([90, 0, 270, 180]);
    await expect(rotated).toContainText("edited");

    const last = rotated.locator("[data-page-id]").last();
    await last.hover();
    await expect(last.getByRole("button", { name: "Move right" })).toHaveCount(
      0,
    );
    await last.getByRole("button", { name: "Move left" }).click();
    expect(await readRotations(rotated, 4)).toEqual([90, 0, 180, 270]);
  });

  test("page numbers typed on a track select only within that track", async ({
    page,
  }) => {
    await openPageEditor(page);
    const rotated = track(page, "rotated-pages.pdf");
    await expect(rotated.locator("[data-page-id]")).toHaveCount(4, {
      timeout: 30_000,
    });
    const selectedIn = (lane: import("@playwright/test").Locator) =>
      lane.locator('[data-page-id][data-selected="true"]');

    await rotated
      .locator("header")
      .getByRole("button", { name: "Select by Page Numbers" })
      .click();
    await page.getByPlaceholder("1,3,5-10").fill("2-3");

    await expect(selectedIn(rotated)).toHaveCount(2);
    await expect(rotated.locator("[data-page-id]").nth(1)).toHaveAttribute(
      "data-selected",
      "true",
    );
    // Narrowing the typed range replaces this track's selection.
    await page.getByPlaceholder("1,3,5-10").fill("4");
    await expect(selectedIn(rotated)).toHaveCount(1);
    await expect(rotated.locator("[data-page-id]").nth(3)).toHaveAttribute(
      "data-selected",
      "true",
    );
  });

  test("a blank page inserted in a gap is written at the size and turn of the page before it", async ({
    page,
  }) => {
    await openPageEditor(page);
    const rotated = track(page, "rotated-pages.pdf");
    await expect(rotated.locator("[data-page-id]")).toHaveCount(4, {
      timeout: 30_000,
    });
    // The gap before page 3, i.e. after page 2 (400 x 600, /Rotate 90).
    await rotated.locator('[data-insert-before="3"]').click();
    await expect(rotated.locator("[data-page-id]")).toHaveCount(5);
    await expect(
      rotated.locator("[data-page-id]").nth(2).locator("[data-blank-page]"),
    ).toBeVisible();
    await expect(rotated).toContainText("edited");

    const download = page.waitForEvent("download", { timeout: 30_000 });
    await page.getByRole("button", { name: "Save as", exact: true }).click();
    const target = path.join(
      fs.mkdtempSync(path.join(os.tmpdir(), "page-tracks-")),
      "rotated-pages.pdf",
    );
    await (await download).saveAs(target);

    const pdf = await PDFDocument.load(fs.readFileSync(target));
    expect(pdf.getPageCount()).toBe(5);
    const blank = pdf.getPage(2);
    expect(blank.getRotation().angle).toBe(90);
    const box = blank.getMediaBox();
    expect(Math.round(box.width)).toBe(400);
    expect(Math.round(box.height)).toBe(600);
  });

  test("the bar inserts a blank page after every selected page", async ({
    page,
  }) => {
    await openPageEditor(page);
    const rotated = track(page, "rotated-pages.pdf");
    const tiles = rotated.locator("[data-page-id]");
    await expect(tiles).toHaveCount(4, { timeout: 30_000 });
    const insertAfter = page.getByRole("button", {
      name: "Insert blank pages after selected pages",
    });
    await expect(insertAfter).toBeDisabled();

    await tiles.nth(1).click();
    await tiles.nth(3).click();
    await insertAfter.click();

    await expect(tiles).toHaveCount(6);
    await expect(tiles.nth(2).locator("[data-blank-page]")).toBeVisible();
    await expect(tiles.nth(5).locator("[data-blank-page]")).toBeVisible();
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(tiles).toHaveCount(4);
  });

  test("the gaps at either end of a track insert a blank page", async ({
    page,
  }) => {
    await openPageEditor(page);
    const rotated = track(page, "rotated-pages.pdf");
    await expect(rotated.locator("[data-page-id]")).toHaveCount(4, {
      timeout: 30_000,
    });

    await rotated.locator('[data-insert-before="1"]').click();
    await rotated.locator('[data-insert-before="6"]').click();

    const tiles = rotated.locator("[data-page-id]");
    await expect(tiles).toHaveCount(6);
    await expect(tiles.first().locator("[data-blank-page]")).toBeVisible();
    await expect(tiles.last().locator("[data-blank-page]")).toBeVisible();
  });

  test("the insertion line marks where a right-to-left drag actually lands", async ({
    page,
  }) => {
    await openPageEditor(page);
    const rotated = track(page, "rotated-pages.pdf");
    expect(await readRotations(rotated, 4)).toEqual([0, 90, 270, 180]);

    const tiles = rotated.locator("[data-page-id]");
    const second = tiles.nth(1);
    const secondId = await second.getAttribute("data-page-id");

    // Drag page 4 leftwards, crossing page 2's right half before settling on
    // its left half. The line must follow the pointer across the midpoint, not
    // stay where the tile was first entered.
    await dragPageOver(page, tiles.nth(3), second, 0.25);
    await expect(dropTarget(page)).toHaveAttribute(
      "data-page-id",
      secondId as string,
    );

    await page.mouse.up();

    // And the drop lands exactly where the line was: 180 ahead of 90.
    expect(await readRotations(rotated, 4)).toEqual([0, 180, 90, 270]);
  });

  test("the insertion line follows the pointer past a tile's midpoint", async ({
    page,
  }) => {
    await openPageEditor(page);
    const rotated = track(page, "rotated-pages.pdf");
    expect(await readRotations(rotated, 4)).toEqual([0, 90, 270, 180]);

    const tiles = rotated.locator("[data-page-id]");
    const thirdId = await tiles.nth(2).getAttribute("data-page-id");

    // Settling on page 2's RIGHT half must mark page 3 instead, since the page
    // is inserted after page 2.
    await dragPageOver(page, tiles.nth(3), tiles.nth(1), 0.75);
    await expect(dropTarget(page)).toHaveAttribute(
      "data-page-id",
      thirdId as string,
    );

    await page.mouse.up();
    expect(await readRotations(rotated, 4)).toEqual([0, 90, 180, 270]);
  });

  test("clicking pages accumulates the selection instead of replacing it", async ({
    page,
  }) => {
    await openPageEditor(page);
    const rotated = track(page, "rotated-pages.pdf");
    const tiles = rotated.locator("[data-page-id]");
    await expect(tiles).toHaveCount(4, { timeout: 30_000 });
    const selected = rotated.locator('[data-page-id][data-selected="true"]');

    await tiles.nth(0).click();
    await expect(selected).toHaveCount(1);

    // The second click must ADD, not move the selection onto page 2.
    await tiles.nth(1).click();
    await expect(selected).toHaveCount(2);

    // Clicking a selected page takes it back out again.
    await tiles.nth(1).click();
    await expect(selected).toHaveCount(1);
    await expect(tiles.nth(0)).toHaveAttribute("data-selected", "true");

    // Shift extends from the last clicked page across the whole run.
    await tiles.nth(3).click({ modifiers: ["Shift"] });
    await expect(selected).toHaveCount(4);
  });

  test("the bar's select all toggles, selecting every page then clearing", async ({
    page,
  }) => {
    await openPageEditor(page);
    const rotated = track(page, "rotated-pages.pdf");
    await expect(rotated.locator("[data-page-id]")).toHaveCount(4, {
      timeout: 30_000,
    });
    const selected = page.locator('[data-page-id][data-selected="true"]');
    const bar = page.locator(".workbench-bar");
    const selectAll = bar.getByRole("button", {
      name: "Select All",
      exact: true,
    });
    const deselectAll = bar.getByRole("button", {
      name: "Deselect All",
      exact: true,
    });

    await rotated.locator("[data-page-id]").first().click();
    await expect(deselectAll).toHaveCount(0);
    await selectAll.click();
    await expect(selected).toHaveCount(4);

    // With everything selected the same button offers the opposite.
    await deselectAll.click();
    await expect(selected).toHaveCount(0);
    await expect(selectAll).toBeVisible();
  });

  test("a bar action applies to every page the clicks accumulated", async ({
    page,
  }) => {
    await openPageEditor(page);
    const rotated = track(page, "rotated-pages.pdf");
    const tiles = rotated.locator("[data-page-id]");
    expect(await readRotations(rotated, 4)).toEqual([0, 90, 270, 180]);

    await tiles.nth(0).click();
    await tiles.nth(2).click();
    await page
      .getByRole("button", { name: "Rotate selected pages right" })
      .click();

    // Only the two clicked pages turn; the ones in between are untouched.
    expect(await readRotations(rotated, 4)).toEqual([90, 90, 0, 180]);
  });

  test("clicking the empty space around the pages deselects everything", async ({
    page,
  }) => {
    await openPageEditor(page);
    const rotated = track(page, "rotated-pages.pdf");
    const tiles = rotated.locator("[data-page-id]");
    await expect(tiles).toHaveCount(4, { timeout: 30_000 });
    const anySelected = page.locator('[data-page-id][data-selected="true"]');

    await tiles.nth(0).click();
    await tiles.nth(2).click();
    await expect(anySelected).toHaveCount(2);

    // The lane runs past its last page; that surface is not a page.
    const box = await rotated.locator("[data-track-lane]").boundingBox();
    if (!box) throw new Error("lane is not laid out");
    const last = await tiles.nth(3).boundingBox();
    if (!last) throw new Error("tile is not laid out");
    await page.mouse.click(
      (last.x + last.width + box.x + box.width) / 2,
      box.y + box.height / 2,
    );
    await expect(anySelected).toHaveCount(0);
  });

  test("a drag that lands on empty lane space keeps the moved selection", async ({
    page,
  }) => {
    await openPageEditor(page);
    const rotated = track(page, "rotated-pages.pdf");
    const tiles = rotated.locator("[data-page-id]");
    await expect(tiles).toHaveCount(4, { timeout: 30_000 });

    await tiles.nth(0).click();
    await tiles.nth(1).click();
    await expect(
      page.locator('[data-page-id][data-selected="true"]'),
    ).toHaveCount(2);

    // Past the last tile is empty lane: the drop releases over the lane, which
    // is also where a deselect click would land.
    await dragPageOnto(page, tiles.nth(0), tiles.nth(3), 1.5);

    await expect
      .poll(() => readRotations(rotated, 4))
      .toEqual([270, 180, 0, 90]);
    await expect(
      page.locator('[data-page-id][data-selected="true"]'),
    ).toHaveCount(2);
  });

  test("a long track mounts only a window of its pages", async ({ page }) => {
    // Built here rather than committed as a fixture: the point is the page
    // COUNT, and 300 pages of real PDF is a lot of bytes to carry in the repo.
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    for (let i = 1; i <= 300; i++) {
      doc
        .addPage([595, 842])
        .drawText(`page ${i}`, { x: 60, y: 700, size: 28, font });
    }
    const longPdf = path.join(os.tmpdir(), `tracks-long-${process.pid}.pdf`);
    fs.writeFileSync(longPdf, await doc.save());

    try {
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto("/editor", {
        waitUntil: "domcontentloaded",
        timeout: 120_000,
      });
      await uploadFiles(page, longPdf);
      await dismissTourTooltip(page);
      await openMultiTool(page);

      await expect(page.locator("section[aria-label]").first()).toContainText(
        "300 pages",
        { timeout: 60_000 },
      );
      // A single file opens wrapped; this test is about the single-row window.
      await page.getByRole("button", { name: "Wrap pages" }).click();
      const lane = page.locator("[data-track-lane]");

      // Mounting all 300 is what made a click cost ~700ms and a drag ~300ms per
      // pointer move, since every tile is a dnd-kit draggable AND droppable.
      const mounted = await page.locator("[data-page-id]").count();
      expect(mounted).toBeGreaterThan(0);
      expect(mounted).toBeLessThan(40);

      // The window follows the lane's scroll rather than being a fixed prefix.
      const firstBefore = await page
        .locator("[data-page-id]")
        .first()
        .getAttribute("data-page-id");
      await lane.evaluate((el) => {
        el.scrollLeft = 9000;
      });
      await expect
        .poll(
          async () =>
            page.locator("[data-page-id]").first().getAttribute("data-page-id"),
          { timeout: 30_000 },
        )
        .not.toBe(firstBefore);
      expect(await page.locator("[data-page-id]").count()).toBeLessThan(40);
    } finally {
      fs.rmSync(longPdf, { force: true });
    }
  });

  test("a single file wraps on entry: rows, no horizontal scroll, still virtualised", async ({
    page,
  }) => {
    // Enough pages that one row overflows and a wrapped one spans many rows, so
    // both the no-scroll and the still-virtualised claims are actually tested.
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    for (let i = 1; i <= 300; i++) {
      doc
        .addPage([595, 842])
        .drawText(`page ${i}`, { x: 60, y: 700, size: 28, font });
    }
    const wrapPdf = path.join(os.tmpdir(), `tracks-wrap-${process.pid}.pdf`);
    fs.writeFileSync(wrapPdf, await doc.save());

    try {
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto("/editor", {
        waitUntil: "domcontentloaded",
        timeout: 120_000,
      });
      await uploadFiles(page, wrapPdf);
      await dismissTourTooltip(page);
      await openMultiTool(page);

      const lane = page.locator("[data-track-lane]");
      await expect(page.locator("section[aria-label]").first()).toContainText(
        "300 pages",
        { timeout: 60_000 },
      );

      // One file, so the editor opens wrapped: the lane doesn't scroll
      // horizontally (overflow-x visible), it grows downward instead.
      await expect
        .poll(() => lane.evaluate((el) => getComputedStyle(el).overflowX), {
          timeout: 30_000,
        })
        .toBe("visible");

      // The pages occupy more than one row (distinct vertical offsets).
      await expect
        .poll(
          () =>
            page
              .locator("[data-page-id]")
              .evaluateAll(
                (nodes) =>
                  new Set(
                    nodes.map((n) => Math.round((n as HTMLElement).offsetTop)),
                  ).size,
              ),
          { timeout: 30_000 },
        )
        .toBeGreaterThan(1);

      // Still virtualised: a 300-page track mounts only a window, not all of it.
      const mounted = await page.locator("[data-page-id]").count();
      expect(mounted).toBeGreaterThan(0);
      expect(mounted).toBeLessThan(200);

      // Toggling off drops back to a single scrolling row (overflow-x auto),
      // wider than the lane.
      await page.getByRole("button", { name: "Wrap pages" }).click();
      await expect
        .poll(() => lane.evaluate((el) => getComputedStyle(el).overflowX), {
          timeout: 30_000,
        })
        .toBe("auto");
      await expect
        .poll(
          () => lane.evaluate((el) => el.scrollWidth > el.clientWidth + 1),
          {
            timeout: 30_000,
          },
        )
        .toBe(true);
    } finally {
      fs.rmSync(wrapPdf, { force: true });
    }
  });

  test("collapsing a track hides its pages, and the header keeps the count", async ({
    page,
  }) => {
    await openPageEditor(page);
    const rotated = track(page, "rotated-pages.pdf");
    await expect(rotated.locator("[data-page-id]")).toHaveCount(4, {
      timeout: 30_000,
    });

    await rotated
      .getByRole("button", { name: "Collapse", exact: true })
      .click();
    await expect(rotated.locator("[data-page-id]")).toHaveCount(0);
    // The header, with its page count, stays visible while collapsed.
    await expect(rotated).toContainText("4 pages");

    await rotated.getByRole("button", { name: "Expand", exact: true }).click();
    await expect(rotated.locator("[data-page-id]")).toHaveCount(4);
  });

  test("zooming scales the pages while the header keeps its size", async ({
    page,
  }) => {
    await openPageEditor(page);
    const rotated = track(page, "rotated-pages.pdf");
    const firstTile = rotated.locator("[data-page-id]").first();
    await expect(firstTile).toBeVisible({ timeout: 30_000 });

    const pageNumber = firstTile.locator("[data-page-index]");
    const fontSize = () =>
      pageNumber.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));

    const tileBefore = await firstTile.boundingBox();
    const headerBefore = await rotated.locator("header").boundingBox();
    const fontBefore = await fontSize();
    if (!tileBefore || !headerBefore) throw new Error("track is not laid out");

    await page.getByRole("button", { name: "Zoom in" }).click();
    await page.getByRole("button", { name: "Zoom in" }).click();

    // The page tile grows...
    await expect
      .poll(async () => (await firstTile.boundingBox())?.width ?? 0, {
        timeout: 30_000,
      })
      .toBeGreaterThan(tileBefore.width + 1);

    // ...and so does the page number...
    await expect
      .poll(fontSize, { timeout: 30_000 })
      .toBeGreaterThan(fontBefore);

    // ...while the header (UI chrome) keeps its height.
    const headerAfter = await rotated.locator("header").boundingBox();
    expect(Math.round(headerAfter?.height ?? 0)).toBe(
      Math.round(headerBefore.height),
    );
  });

  test("the hover controls scale with the page on zoom", async ({ page }) => {
    await openPageEditor(page);
    const rotated = track(page, "rotated-pages.pdf");
    const firstTile = rotated.locator("[data-page-id]").first();
    await expect(firstTile).toBeVisible({ timeout: 30_000 });

    const pill = firstTile.locator('[data-hover-action-menu="true"]');
    const pillBefore = await pill.boundingBox();
    if (!pillBefore) throw new Error("hover controls are not laid out");

    await page.getByRole("button", { name: "Zoom in" }).click();
    await page.getByRole("button", { name: "Zoom in" }).click();

    // The pill grows with the page, so its buttons stay proportionate.
    await expect
      .poll(async () => (await pill.boundingBox())?.width ?? 0, {
        timeout: 30_000,
      })
      .toBeGreaterThan(pillBefore.width + 1);
  });

  test("the page's view button opens a large preview of that page", async ({
    page,
  }) => {
    await openPageEditor(page);
    const rotated = track(page, "rotated-pages.pdf");
    const firstTile = rotated.locator("[data-page-id]").first();
    await expect(firstTile).toBeVisible({ timeout: 30_000 });

    await firstTile.hover();
    await firstTile.getByRole("button", { name: "View page" }).click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("Page 1 of 4");
    await expect(dialog.locator("img")).toBeVisible({ timeout: 30_000 });

    // Previous is disabled on the first page; Next pages forward.
    await expect(
      dialog.getByRole("button", { name: "Previous page" }),
    ).toBeDisabled();
    await dialog.getByRole("button", { name: "Next page" }).click();
    await expect(dialog).toContainText("Page 2 of 4");

    // Viewing must not select the page: the modal portals to the body but is a
    // React child of the track, so its events must not bubble to the tiles.
    const anySelected = page.locator('[data-page-id][data-selected="true"]');
    await expect(anySelected).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(anySelected).toHaveCount(0);
  });

  test("the eye opens that track's file in the viewer", async ({ page }) => {
    await openPageEditor(page);
    const rotated = track(page, "rotated-pages.pdf");
    await expect(rotated.locator("[data-page-id]")).toHaveCount(4, {
      timeout: 30_000,
    });

    // Second track, so landing on the first file would look like success.
    await rotated.getByRole("button", { name: "Open in Viewer" }).click();

    await expect(page.getByTestId("page-tracks")).toHaveCount(0);
    await expect(viewerActiveFile(page)).toHaveText("rotated-pages.pdf");
  });

  test("the eye commits pending edits without asking, then views them", async ({
    page,
  }) => {
    await openPageEditor(page);
    const rotated = track(page, "rotated-pages.pdf");
    const tiles = rotated.locator("[data-page-id]");
    await expect(tiles).toHaveCount(4, { timeout: 30_000 });

    // Dirty the very file being opened: the save gives it a new id, so the
    // viewer target has to follow the version bump.
    const last = tiles.nth(3);
    await last.hover();
    await last.getByRole("button", { name: "Delete page" }).click();
    await expect(tiles).toHaveCount(3);

    await rotated.getByRole("button", { name: "Open in Viewer" }).click();

    await expect(
      page.getByRole("heading", { name: "Unsaved Changes" }),
    ).toBeHidden();

    // Landed in the viewer on the file the eye named. Saving gives every
    // changed file a NEW id, and the viewer drops an active file that has left
    // the workbench, so this only holds if the target is re-pointed.
    await expect(page.getByTestId("page-tracks")).toHaveCount(0, {
      timeout: 90_000,
    });
    await expect(viewerActiveFile(page)).toHaveText("rotated-pages.pdf", {
      timeout: 60_000,
    });

    // And the pending edit was written rather than dropped.
    await openMultiTool(page);
    const saved = track(page, "rotated-pages.pdf");
    await expect(saved).toContainText("v2", { timeout: 90_000 });
    await expect(saved.locator("[data-page-id]")).toHaveCount(3);
  });
});
