// Making a page of pictures editable: read it with OCR and write the words as invisible text
// (render mode 3) over the ink, the layer the scanned-text editing already works on.

import type { EditorDocument } from "@editor/tools/pdfTextEditor/model/EditorDocument";
import type { Page } from "@editor/tools/pdfTextEditor/model/Page";
import type { TextRun } from "@editor/tools/pdfTextEditor/model/TextRun";
import {
  RENDER_MODE_INVISIBLE,
  type PageRect,
  type PageSnapshot,
} from "@editor/tools/pdfTextEditor/types";
import {
  INK_SCALE,
  capturePatch,
} from "@editor/tools/pdfTextEditor/pdfium/BackgroundSampler";
import {
  removeMemberPtrs,
  rotateObjectAbout,
} from "@editor/tools/pdfTextEditor/commands/editTextHelpers";
import {
  invisibleText,
  type Canvas,
} from "@editor/tools/pdfTextEditor/commands/scanPaint";
import { getLocalFontBytes } from "@editor/tools/pdfTextEditor/util/localFonts";
import {
  loadBundledFile,
  loadScriptScanFaces,
  scanScriptsOf,
} from "@editor/tools/pdfTextEditor/util/scanFontLibrary";
import { median } from "@editor/tools/pdfTextEditor/util/median";
import {
  readScan,
  type BestReading,
  type Recognise,
} from "@editor/tools/pdfTextEditor/util/ocrImage";

// The recogniser tops out at 10 000 px a side; this keeps drawing sheets quick too.
const MAX_SIDE_PX = 4200;
// Real text covering less of the page than this is stamps over a scan (an e-signature ID, its
// name and date fields, a page number). Counting characters instead skips signed pages.
const STAMP_COVER_MAX = 0.03;

// PDFium writes a font object for every word set in a standard font name, but one for a font
// loaded from a file, so the layer is set in a loaded face.
const LAYER_FAMILY = "OCR layer";

const hasBigPicture = (page: PageSnapshot) =>
  page.images.some(
    (img) =>
      img.bounds.width * img.bounds.height > page.width * page.height * 0.5,
  );

/** A page that is one big picture with at most a stamp or page number of real text: a scan nobody has OCR'd. */
export function isUnreadScan(page: PageSnapshot): boolean {
  if (!hasBigPicture(page)) return false;
  if (page.runs.some((run) => run.renderMode === RENDER_MODE_INVISIBLE))
    return false;
  const typed = page.runs.reduce(
    (area, run) => area + run.bounds.width * run.bounds.height,
    0,
  );
  return typed < page.width * page.height * STAMP_COVER_MAX;
}

// "Print to PDF" and some exporters draw every letter as an outline and write no text at all.
const LETTER_SHAPES_MIN = 80;
const LETTER_MAX_HEIGHT_PT = 30;

export function isOutlinedText(page: PageSnapshot): boolean {
  if (page.runs.length > 0) return false;
  const letters = (page.shapes ?? []).filter(
    (shape) =>
      shape.bounds.height > 0 &&
      shape.bounds.height <= LETTER_MAX_HEIGHT_PT &&
      shape.bounds.width <= LETTER_MAX_HEIGHT_PT * 2,
  );
  return letters.length >= LETTER_SHAPES_MIN;
}

export interface PageWord {
  text: string;
  /** Baseline start, raw page space. */
  x: number;
  y: number;
  length: number;
  fontSize: number;
  /** Quarter turns anticlockwise of the text's direction. */
  turns: number;
}

const DIRECTIONS = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];

const DESCENT = 0.22;
const descends = (text: string) => /[gjpqyQ,;()[\]{}]/.test(text);
const IDEOGRAPHS = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;

/** Share of the font size a word's tight ink box covers. */
function inkShare(text: string): number {
  if (IDEOGRAPHS.test(text)) return 0.9;
  const tall = /[A-Z0-9bdfhiklt!?%$&/\\|()[\]{}]|\P{Script=Latin}/u.test(text);
  return (tall ? 0.72 : 0.52) + (descends(text) ? DESCENT : 0);
}

export function placeWords(
  reading: BestReading,
  /** Page area of the picture that was read, and its pixels per point. */
  area: PageRect,
  scale: number,
): PageWord[] {
  const toPage = (x: number, y: number) => {
    const p = reading.toSource({ x, y });
    return { x: area.x + p.x / scale, y: area.y + area.height - p.y / scale };
  };
  const [dx, dy] = DIRECTIONS[reading.turns];
  return reading.lines.flatMap((line) => {
    const lettered = line.filter((w) => /[\p{L}\p{N}]/u.test(w.text));
    if (lettered.length === 0) return [];
    const size = median(lettered.map((w) => w.height / inkShare(w.text)));
    const baselineOf = (w: (typeof line)[number]) =>
      w.y + w.height - (descends(w.text) ? size * DESCENT : 0);
    const lineBaseline = median(lettered.map(baselineOf));
    return line.map((w, i) => {
      // A dash or a dot has no foot on the baseline.
      const baseline = lettered.includes(w) ? baselineOf(w) : lineBaseline;
      const middle = toPage(w.x + w.width / 2, baseline);
      const length = w.width / scale;
      const spaced = i < line.length - 1 && !IDEOGRAPHS.test(w.text);
      return {
        text: spaced ? `${w.text} ` : w.text,
        x: middle.x - (dx * length) / 2,
        y: middle.y - (dy * length) / 2,
        length,
        fontSize: size / scale,
        turns: reading.turns,
      };
    });
  });
}

/** Reads the page as it is drawn now. Words already there as real text are left out. */
export async function readPageWords(
  doc: EditorDocument,
  page: Page,
  recognise: Recognise,
): Promise<PageWord[]> {
  const d = page.display;
  const scale = Math.min(
    INK_SCALE,
    MAX_SIDE_PX / Math.max(d.cropWidth, d.cropHeight),
  );
  const patch = capturePatch(
    doc.module,
    page,
    {
      x: d.cropLeft,
      y: d.cropBottom,
      width: d.cropWidth,
      height: d.cropHeight,
    },
    scale,
  );
  if (!patch) return [];
  const gray = new Uint8Array(patch.width * patch.height);
  for (let i = 0; i < gray.length; i++)
    gray[i] =
      (patch.rgba[i * 4] * 77 +
        patch.rgba[i * 4 + 1] * 150 +
        patch.rgba[i * 4 + 2] * 29) >>
      8;
  const typed = page.runs
    .filter((run) => run.renderMode !== RENDER_MODE_INVISIBLE)
    .map((run) => run.bounds);
  const perPoint = patch.width / patch.rect.width;
  // Blanked, or a level stamp that reads well hides that the scan under it lies sideways.
  const top = patch.rect.y + patch.rect.height;
  for (const b of typed) {
    const from = Math.max(0, Math.floor((b.x - patch.rect.x) * perPoint));
    const to = Math.min(
      patch.width,
      Math.ceil((b.x + b.width - patch.rect.x) * perPoint),
    );
    const first = Math.max(0, Math.floor((top - b.y - b.height) * perPoint));
    const end = Math.min(patch.height, Math.ceil((top - b.y) * perPoint));
    for (let y = first; y < end && from < to; y++)
      gray.fill(255, y * patch.width + from, y * patch.width + to);
  }
  const reading = await readScan(
    { data: gray, width: patch.width, height: patch.height },
    recognise,
    d.rotate,
  );
  const words = placeWords(reading, patch.rect, perPoint);
  return words.filter((w) => {
    const [dx, dy] = DIRECTIONS[w.turns];
    const cx = w.x + (dx * w.length - dy * w.fontSize * 0.7) / 2;
    const cy = w.y + (dy * w.length + dx * w.fontSize * 0.7) / 2;
    return !typed.some(
      (b) => cx > b.x && cx < b.x + b.width && cy > b.y && cy < b.y + b.height,
    );
  });
}

function ocrObjects(run: TextRun): Array<[number, number]> {
  const [ptrs, containers] = run.paragraphLeafPtrs.length
    ? [run.paragraphLeafPtrs, run.paragraphLeafContainers]
    : [run.mergedFromPtrs.length ? run.mergedFromPtrs : [run.pdfiumObjPtr], []];
  return ptrs.map((ptr, i) => [ptr, containers[i] ?? run.containerPtr]);
}

/**
 * Put `words` on the page as its text layer, replacing any earlier one. The
 * page's run model is stale afterwards; returns true when runs were removed,
 * which also voids undo steps that name them.
 */
export async function writeTextLayer(
  doc: EditorDocument,
  page: Page,
  words: PageWord[],
): Promise<boolean> {
  const scripts = scanScriptsOf(words.map((w) => w.text).join(""));
  if (scripts.length) await loadScriptScanFaces(scripts).catch(() => undefined);
  if (!getLocalFontBytes(LAYER_FAMILY))
    await loadBundledFile(
      "LiberationSans-Regular.ttf",
      LAYER_FAMILY,
      LAYER_FAMILY,
      false,
    );
  const m = doc.module;
  const old = page.runs.filter(
    (run) => run.renderMode === RENDER_MODE_INVISIBLE && !run.hiddenText,
  );
  const objects = new Map(old.flatMap(ocrObjects));
  removeMemberPtrs(m, page, [...objects.keys()], objects, 0);
  const canvas: Canvas = {
    doc,
    page,
    tagMarks: [],
    created: [],
    textPtrs: [],
    searchableFontPtr: 0,
  };
  for (const w of words) {
    const letters = w.text.trimEnd().length;
    const ptrs = invisibleText(
      canvas,
      w.text,
      // The box handed over holds the trailing space too; the letters keep `length`.
      { left: w.x, right: w.x + (w.length * w.text.length) / letters },
      w.y,
      w.fontSize,
      { originalFontPtr: 0, family: LAYER_FAMILY },
    );
    const [cos, sin] = DIRECTIONS[w.turns];
    if (w.turns)
      for (const p of ptrs) rotateObjectAbout(m, p, w.x, w.y, cos, sin);
  }
  return old.length > 0;
}
