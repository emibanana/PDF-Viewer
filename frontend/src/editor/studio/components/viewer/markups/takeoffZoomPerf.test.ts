import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { PDFDocument, PDFName, PDFString, type PDFRef } from "@cantoo/pdf-lib";
import { init } from "@embedpdf/pdfium";
import { PdfiumNative } from "@embedpdf/engines/pdfium";
import { PdfAnnotationSubtype, Task } from "@embedpdf/models";
import type { PdfAnnotationObject, PdfDocumentObject, PdfErrorReason, PdfPageObject } from "@embedpdf/models";
import type { AnnotationTool } from "@embedpdf/plugin-annotation";
import {
  APPEARANCE_SETTLE_MS,
  annotationNeedsAppearance,
  installAppearanceGate,
  type AppearanceHost,
  type AppearanceLookup,
} from "../../../../core/components/viewer/annotationAppearanceGate";
import { registerAnnotationTools } from "../../../../core/components/viewer/annotationTools";
import type { PageScale } from "../../../services/markups/pageScaleStore";
import { registerCloudTools } from "./cloudTools";
import { registerMeasureTools } from "./measureTools";

/**
 * Performance test for zooming a heavily marked-up takeoff sheet.
 *
 * Drives the real PDFium executor the viewer's worker runs, so the pixel counts are what the
 * annotation layer would rasterise. The baseline replays what the plugin asks for during a zoom
 * glide (every annotation's appearance at every frame's scale); the gated run goes through the
 * real tool registry and `installAppearanceGate`. Pixel counts are asserted; timings are logged.
 *
 * Set VIEWER_PERF_PDF to a file path to run the same measurement on a real document, and
 * VITEST_CONSOLE=1 to see the numbers.
 */

const A1 = { width: 2384, height: 1684 };
const DPR = 1.5;
/** Fit-width on a desktop window to 400%, as a Ctrl+wheel glide passes through it. */
const GLIDE = Array.from({ length: 12 }, (_, i) => 0.6 * Math.pow(4 / 0.6, i / 11));

let pdfium: PdfiumNative;

beforeAll(async () => {
  const require = createRequire(import.meta.url);
  const wasmBinary = readFileSync(require.resolve("@embedpdf/pdfium/pdfium.wasm"));
  const module = await init({ wasmBinary });
  module.PDFiumExt_Init();
  pdfium = new PdfiumNative(module);
});

afterEach(() => {
  vi.useRealTimers();
});

function done<T>(task: Task<T, PdfErrorReason>): T {
  let value: T | undefined;
  let error: unknown;
  task.wait(
    (v) => {
      value = v;
    },
    (e) => {
      error = e;
    },
  );
  if (error) throw new Error(JSON.stringify(error));
  if (value === undefined) throw new Error("PDFium task did not settle synchronously");
  return value;
}

type Point = [number, number];

/** A takeoff sheet as Bluebeam writes one: dimension, area and count markups, each with an appearance stream. */
async function buildTakeoffSheet(markups: number): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([A1.width, A1.height]);
  for (let i = 0; i < 400; i++) {
    const y = 40 + ((i * 37) % (A1.height - 80));
    page.drawLine({ start: { x: 40, y }, end: { x: A1.width - 40, y: y + (i % 7) }, thickness: 0.3 });
  }
  const ctx = pdf.context;
  const refs: PDFRef[] = [];
  for (let i = 0; i < markups; i++) {
    const kind = i % 10 < 5 ? "PolyLineDimension" : i % 10 < 6 ? "PolygonDimension" : "PolygonCount";
    const ox = 60 + ((i * 211) % (A1.width - 240));
    const oy = 60 + ((i * 127) % (A1.height - 180));
    const points: Point[] =
      kind === "PolygonCount"
        ? [
            [ox, oy + 6],
            [ox + 4, oy],
            [ox + 14, oy + 14],
            [ox + 4, oy + 4],
          ]
        : kind === "PolygonDimension"
          ? [
              [ox, oy],
              [ox + 120, oy],
              [ox + 120, oy + 90],
              [ox, oy + 90],
            ]
          : [
              [ox, oy],
              [ox + 90, oy + 10],
              [ox + 110, oy + 60],
              [ox + 150, oy + 70],
            ];
    const xs = points.map((p) => p[0]);
    const ys = points.map((p) => p[1]);
    const rect = [Math.min(...xs) - 4, Math.min(...ys) - 4, Math.max(...xs) + 4, Math.max(...ys) + 4];
    const closed = kind !== "PolyLineDimension";
    const path = points.map(([x, y], j) => `${x} ${y} ${j === 0 ? "m" : "l"}`).join(" ");
    const appearance = ctx.register(
      ctx.stream(`q 1 0 0 RG 1 0.5 0.5 rg 2 w ${path} ${closed ? "b" : "S"} Q`, {
        Type: "XObject",
        Subtype: "Form",
        BBox: rect,
      }),
    );
    const annotation = ctx.obj({
      Type: "Annot",
      Subtype: closed ? "Polygon" : "PolyLine",
      IT: kind,
      Rect: rect,
      Vertices: points.flat(),
      C: [1, 0, 0],
      F: 4,
      AP: { N: appearance },
    });
    annotation.set(PDFName.of("NM"), PDFString.of(`takeoff-${i}`));
    refs.push(ctx.register(annotation));
  }
  page.node.set(PDFName.of("Annots"), ctx.obj(refs));
  return pdf.save();
}

function openDocument(bytes: Uint8Array, id: string): PdfDocumentObject {
  const content = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  return done(pdfium.openDocumentBuffer({ id, content }));
}

/** The tools the running viewer holds: the plugin's base tools, then core's, then the studio markup tools. */
function viewerTools(): AnnotationTool[] {
  const tools = new Map<string, AnnotationTool>();
  const pluginBase = (id: string, type: PdfAnnotationSubtype) =>
    tools.set(id, {
      id,
      name: id,
      matchScore: (a: PdfAnnotationObject) => (a.type === type ? 1 : 0),
      interaction: { exclusive: true, cursor: "crosshair" },
      defaults: { type },
      behavior: {},
      pointerHandler: { annotationType: type, create: () => ({}) },
    } as unknown as AnnotationTool);
  pluginBase("line", PdfAnnotationSubtype.LINE);
  pluginBase("polyline", PdfAnnotationSubtype.POLYLINE);
  pluginBase("polygon", PdfAnnotationSubtype.POLYGON);
  pluginBase("square", PdfAnnotationSubtype.SQUARE);
  pluginBase("circle", PdfAnnotationSubtype.CIRCLE);
  const api = {
    getTool: (id: string) => tools.get(id),
    getTools: () => [...tools.values()],
    addTool: (tool: AnnotationTool) => {
      tools.set(tool.id, tool);
    },
  };
  registerAnnotationTools(api);
  registerMeasureTools(api, (): PageScale | null => null);
  registerCloudTools(api);
  return [...tools.values()];
}

function findTool(tools: AnnotationTool[], annotation: PdfAnnotationObject): AnnotationTool | null {
  let best: AnnotationTool | null = null;
  let bestScore = 0;
  for (const tool of tools) {
    const score = tool.matchScore?.(annotation) ?? 0;
    if (score > bestScore) {
      best = tool;
      bestScore = score;
    }
  }
  return best;
}

function lookupFor(tools: AnnotationTool[], pages: PdfAnnotationObject[][]): AppearanceLookup {
  const byUid: Record<string, { object: PdfAnnotationObject }> = {};
  const pageUids: Record<number, string[]> = {};
  pages.forEach((list, index) => {
    pageUids[index] = list.map((a) => a.id);
    for (const a of list) byUid[a.id] = { object: a };
  });
  return {
    forDocument: () => ({ getState: () => ({ pages: pageUids, byUid }) }),
    findToolForAnnotation: (a: PdfAnnotationObject) => findTool(tools, a),
  } as unknown as AppearanceLookup;
}

interface Cost {
  engineCalls: number;
  megapixels: number;
  ms: number;
}

function rasterise(doc: PdfDocumentObject, page: PdfPageObject, scaleFactor: number, cost: Cost) {
  const started = performance.now();
  const map = done(pdfium.renderPageAnnotationsRaw(doc, page, { scaleFactor, dpr: DPR }));
  cost.ms += performance.now() - started;
  cost.engineCalls++;
  for (const modes of Object.values(map)) {
    for (const mode of Object.values(modes)) {
      if (mode) cost.megapixels += (mode.data.width * mode.data.height) / 1e6;
    }
  }
  return map;
}

/** What the plugin's annotation layer asks the engine for, frame by frame, without the gate. */
function ungatedGlide(doc: PdfDocumentObject, page: PdfPageObject): Cost {
  const cost: Cost = { engineCalls: 0, megapixels: 0, ms: 0 };
  for (const scale of GLIDE) rasterise(doc, page, scale, cost);
  return cost;
}

function gatedGlide(doc: PdfDocumentObject, page: PdfPageObject, lookup: AppearanceLookup): Cost {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const cost: Cost = { engineCalls: 0, megapixels: 0, ms: 0 };
  const host: AppearanceHost = {
    getPageAppearances: (_pageIndex, options) => {
      const task = new Task<Record<string, unknown>, PdfErrorReason>();
      task.resolve(rasterise(doc, page, options?.scaleFactor ?? 1, cost));
      return task;
    },
  };
  installAppearanceGate(host, lookup);
  for (const scale of GLIDE) {
    host.getPageAppearances(page.index, { scaleFactor: scale, dpr: DPR }, doc.id);
    vi.advanceTimersByTime(16);
  }
  vi.advanceTimersByTime(APPEARANCE_SETTLE_MS);
  vi.useRealTimers();
  return cost;
}

function report(label: string, before: Cost, after: Cost) {
  const row = (c: Cost) => `${c.engineCalls} renders, ${c.megapixels.toFixed(0)} Mpx, ${c.ms.toFixed(0)} ms`;
  console.info(`[takeoff zoom perf] ${label}\n  plugin as shipped: ${row(before)}\n  gated:             ${row(after)}`);
}

describe("zooming a takeoff sheet", () => {
  it("rasterises no markup appearances once the markups draw as vectors", { timeout: 60_000 }, async () => {
    const doc = openDocument(await buildTakeoffSheet(300), "takeoff");
    const page = doc.pages[0];
    const annotations = done(pdfium.getPageAnnotations(doc, page));
    expect(annotations).toHaveLength(300);

    const tools = viewerTools();
    const bitmapped = annotations
      .filter((a) => annotationNeedsAppearance(a, findTool(tools, a)))
      .map((a) => `${a.id}: ${findTool(tools, a)?.id ?? "no tool"}`);
    expect(bitmapped).toEqual([]);

    const before = ungatedGlide(doc, page);
    const after = gatedGlide(doc, page, lookupFor(tools, [annotations]));
    report("synthetic A1, 300 markups, 60% to 400%", before, after);

    expect(before.megapixels).toBeGreaterThan(100);
    expect(after.engineCalls).toBe(0);
    pdfium.closeDocument(doc);
  });

  it(
    "rasterises a page that still needs appearances once, at the scale the zoom settles on",
    { timeout: 60_000 },
    async () => {
      const doc = openDocument(await buildTakeoffSheet(300), "takeoff-bitmap");
      const page = doc.pages[0];
      const annotations = done(pdfium.getPageAnnotations(doc, page));
      const bitmapTools = viewerTools().map((tool) => ({
        ...tool,
        behavior: { ...tool.behavior, useAppearanceStream: true },
      })) as AnnotationTool[];

      const before = ungatedGlide(doc, page);
      const after = gatedGlide(doc, page, lookupFor(bitmapTools, [annotations]));
      report("synthetic A1, 300 bitmap markups, 60% to 400%", before, after);

      expect(before.engineCalls).toBe(GLIDE.length);
      expect(after.engineCalls).toBe(2);
      expect(after.megapixels).toBeLessThan(before.megapixels / 2);
      pdfium.closeDocument(doc);
    },
  );

  const realFile = process.env.VIEWER_PERF_PDF;
  it.skipIf(!realFile)("measures the document in VIEWER_PERF_PDF", { timeout: 300_000 }, () => {
    const doc = openDocument(new Uint8Array(readFileSync(realFile!)), "real");
    const tools = viewerTools();
    const pages = doc.pages.map((page) => done(pdfium.getPageAnnotations(doc, page)));
    const lookup = lookupFor(tools, pages);
    for (const page of doc.pages) {
      if (pages[page.index].length === 0) continue;
      const before = ungatedGlide(doc, page);
      const after = gatedGlide(doc, page, lookup);
      report(`page ${page.index + 1}, ${pages[page.index].length} annotations`, before, after);
      expect(after.megapixels).toBeLessThanOrEqual(before.megapixels);
    }
    pdfium.closeDocument(doc);
  });
});
