import { pdfWorkerManager } from "@editor/services/pdfWorkerManager";
import { buildPageText, rectsForRange, snippetFor, type PageRect, type PageText, type PdfTextItem } from "@editor/services/search/pageText";
import { compileQuery, type PageMatcher, type SearchOptions } from "@editor/services/search/searchQuery";

/** A document the search can read. `fingerprint` changes whenever its bytes do, so the page-text cache stays valid. */
export interface SearchSource {
  key: string;
  name: string;
  fingerprint: string;
  readBytes: () => Promise<ArrayBuffer>;
}

export interface SearchHit {
  id: string;
  sourceKey: string;
  pageIndex: number;
  before: string;
  match: string;
  after: string;
  rects: PageRect[];
}

export interface SourceResult {
  key: string;
  name: string;
  pageCount: number;
  /** Pages that carry no text layer, which a scanned drawing set has until OCR exists. */
  pagesWithoutText: number;
  hits: SearchHit[];
  error?: string;
}

const MAX_HITS_PER_SOURCE = 2000;
const MAX_CACHED_DOCUMENTS = 6;

const textCache = new Map<string, PageText[]>();

function remember(fingerprint: string, pages: PageText[]) {
  textCache.delete(fingerprint);
  textCache.set(fingerprint, pages);
  while (textCache.size > MAX_CACHED_DOCUMENTS) {
    const oldest = textCache.keys().next().value;
    if (oldest === undefined) break;
    textCache.delete(oldest);
  }
}

let measureContext: CanvasRenderingContext2D | null | undefined;

/**
 * Measures text in the page's own font family where the browser has it, so a hit in the middle
 * of a proportional-font line is not placed by an even split of the line. Null when there is no
 * canvas (tests, workers), which leaves the even split.
 */
function measurerFor(styles: Record<string, { fontFamily?: string }>): PageText["measure"] | undefined {
  if (measureContext === undefined) {
    measureContext = typeof document === "undefined" ? null : document.createElement("canvas").getContext("2d");
  }
  const context = measureContext;
  if (!context) return undefined;
  return (item, text) => {
    const family = (item.fontName && styles[item.fontName]?.fontFamily) || "sans-serif";
    context.font = `100px ${family}`;
    return context.measureText(text).width;
  };
}

async function extractPages(source: SearchSource, signal: AbortSignal): Promise<PageText[]> {
  const cached = textCache.get(source.fingerprint);
  if (cached) return cached;
  const bytes = await source.readBytes();
  // pdf.js takes ownership of the buffer it is given.
  const pdf = await pdfWorkerManager.createDocument(bytes.slice(0), { openTimeoutMs: 30_000 });
  try {
    const pages: PageText[] = [];
    for (let number = 1; number <= pdf.numPages; number++) {
      if (signal.aborted) throw new DOMException("aborted", "AbortError");
      const page = await pdf.getPage(number);
      const viewport = page.getViewport({ scale: 1, rotation: 0 });
      const content = await page.getTextContent();
      const measure = measurerFor(content.styles);
      const items = content.items.filter((item): item is typeof item & PdfTextItem => "str" in item) as PdfTextItem[];
      pages.push(
        buildPageText(items, (x, y) => {
          const [vx, vy] = viewport.convertToViewportPoint(x, y);
          return [vx, vy];
        }, measure),
      );
      page.cleanup();
    }
    remember(source.fingerprint, pages);
    return pages;
  } finally {
    await pdfWorkerManager.destroyDocument(pdf);
  }
}

function hitsOnPage(source: SearchSource, pageIndex: number, page: PageText, match: PageMatcher): SearchHit[] {
  return match(page.text).map((range) => {
    const snippet = snippetFor(page.text, range);
    return {
      id: `${source.key}:${pageIndex}:${range.start}`,
      sourceKey: source.key,
      pageIndex,
      ...snippet,
      rects: rectsForRange(page, range),
    };
  });
}

export type SearchRunOutcome = { ok: true } | { ok: false; error: "empty" | "invalid" };

/**
 * Searches the sources one after another, reporting each as soon as it is done so the panel
 * can fill in while later files are still being read. A source that cannot be read is reported
 * with an error and does not stop the run.
 */
export async function runSearch(
  sources: SearchSource[],
  query: string,
  options: SearchOptions,
  signal: AbortSignal,
  onSource: (result: SourceResult) => void,
): Promise<SearchRunOutcome> {
  const compiled = compileQuery(query, options);
  if (!compiled.ok) return compiled;
  for (const source of sources) {
    if (signal.aborted) break;
    try {
      const pages = await extractPages(source, signal);
      const hits: SearchHit[] = [];
      let pagesWithoutText = 0;
      pages.forEach((page, pageIndex) => {
        if (page.text.trim().length === 0) pagesWithoutText++;
        if (hits.length < MAX_HITS_PER_SOURCE) hits.push(...hitsOnPage(source, pageIndex, page, compiled.match));
      });
      onSource({
        key: source.key,
        name: source.name,
        pageCount: pages.length,
        pagesWithoutText,
        hits: hits.slice(0, MAX_HITS_PER_SOURCE),
      });
    } catch (error) {
      if (signal.aborted) break;
      onSource({
        key: source.key,
        name: source.name,
        pageCount: 0,
        pagesWithoutText: 0,
        hits: [],
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return { ok: true };
}
