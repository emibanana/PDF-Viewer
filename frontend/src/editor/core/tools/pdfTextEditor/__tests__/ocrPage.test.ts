// @vitest-environment node
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { PDFDocument } from "@cantoo/pdf-lib";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { EditorDocument } from "@editor/tools/pdfTextEditor/model/EditorDocument";
import { PdfiumTextReader } from "@editor/tools/pdfTextEditor/pdfium/PdfiumTextReader";
import { EditTextCommand } from "@editor/tools/pdfTextEditor/commands/EditTextCommand";
import { exportToBlob } from "@editor/tools/pdfTextEditor/util/exportPdf";
import {
  readPageWords,
  writeTextLayer,
} from "@editor/tools/pdfTextEditor/util/ocrPage";

beforeAll(async () => {
  const wasm = await readFile(
    createRequire(import.meta.url).resolve("@embedpdf/pdfium/pdfium.wasm"),
  );
  const font = await readFile("public/fonts/LiberationSans-Regular.ttf");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: unknown) =>
      String(url).endsWith(".ttf")
        ? new Response(font)
        : new Response(wasm, {
            headers: { "Content-Type": "application/wasm" },
          }),
    ),
  );
});

afterAll(() => vi.unstubAllGlobals());

test("the recogniser is not shown the page's real text", async () => {
  const source = await PDFDocument.create();
  source
    .addPage([600, 800])
    .drawText("Envelope ID 00000000", { x: 20, y: 780 });
  const doc = await EditorDocument.open(await source.save());
  const page = doc.page(0);
  PdfiumTextReader.populate(doc, page);
  let darkest = 255;

  await readPageWords(doc, page, async ({ data }) => {
    for (const value of data) darkest = Math.min(darkest, value);
    return { lines: [], angle: 0 };
  });

  expect(darkest).toBe(255);
  doc.dispose();
});

test("the text layer shares one font however many words it has", async () => {
  const source = await PDFDocument.create();
  source.addPage([600, 800]);
  const doc = await EditorDocument.open(await source.save());
  const page = doc.page(0);
  PdfiumTextReader.populate(doc, page);

  await writeTextLayer(
    doc,
    page,
    Array.from({ length: 40 }, (_, i) => ({
      text: "word ",
      x: 40,
      y: 780 - i * 18,
      length: 30,
      fontSize: 11,
      turns: 0,
    })),
  );
  page.markNeedsGenerate();
  const saved = await (await exportToBlob(doc)).text();

  // A Type0 font and the CID font under it.
  expect(saved.match(/\/Type\s*\/Font\b/g)?.length).toBeLessThanOrEqual(2);
  doc.dispose();
});

test("an edited line stays in its place in the page's text", async () => {
  const source = await PDFDocument.create();
  // A picture under the words is what makes them a scan's, not hidden text.
  const white = await source.embedPng(
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/58BAwAI/AL+GwTzHgAAAABJRU5ErkJggg==",
  );
  source.addPage([600, 800]).drawImage(white, { width: 600, height: 800 });
  const doc = await EditorDocument.open(await source.save());
  const page = doc.page(0);
  PdfiumTextReader.populate(doc, page);
  // Words as tight as a real line, so a longer replacement squeezes the ones after it.
  const line = (words: string[], y: number) =>
    words.map((word, i) => ({
      text: i < words.length - 1 ? `${word} ` : word,
      x: 40 + words.slice(0, i).join("").length * 6 + i * 3.5,
      y,
      length: word.length * 6,
      fontSize: 12,
      turns: 0,
    }));
  await writeTextLayer(doc, page, [
    ...line(
      "after receiving a claim for payment under this contract".split(" "),
      700,
    ),
    ...line(["delta", "echo", "foxtrot"], 500),
  ]);
  page.markNeedsGenerate();
  page.flushGenerate(doc.module);
  page.setRuns([]);
  page.loaded = false;
  PdfiumTextReader.populate(doc, page);
  const first = page.runs.find((run) => run.text.includes("claim"))!;
  const text = async () => {
    const saved = await EditorDocument.open(
      new Uint8Array(await (await exportToBlob(doc)).arrayBuffer()),
    );
    const m = saved.module;
    const handle = m.FPDFText_LoadPage(saved.page(0).pagePtr);
    const chars = m.FPDFText_CountChars(handle);
    let read = "";
    for (let i = 0; i < chars; i++)
      read += String.fromCodePoint(m.FPDFText_GetUnicode(handle, i));
    m.FPDFText_ClosePage(handle);
    saved.dispose();
    return read.replace(/\s+/g, " ").trim();
  };

  const edit = new EditTextCommand({
    pageIndex: 0,
    runId: first.id,
    nextText: first.text.replace("claim", "demand"),
  });
  edit.apply(doc);
  expect(first.scanEdit).toBeTruthy();
  expect(await text()).toBe(
    "after receiving a demand for payment under this contract delta echo foxtrot",
  );

  edit.revert(doc);
  expect(await text()).toBe(
    "after receiving a claim for payment under this contract delta echo foxtrot",
  );
  doc.dispose();
});
