import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PdfAnnotationSubtype, Task } from "@embedpdf/models";
import type { PdfAnnotationObject, PdfErrorReason } from "@embedpdf/models";
import type { AnnotationTool } from "@embedpdf/plugin-annotation";
import {
  APPEARANCE_SETTLE_MS,
  installAppearanceGate,
  type AppearanceHost,
  type AppearanceLookup,
} from "@editor/components/viewer/annotationAppearanceGate";

type Map = Record<string, unknown>;

function annotation(
  id: string,
  type: PdfAnnotationSubtype,
): PdfAnnotationObject {
  return { id, type, pageIndex: 0 } as unknown as PdfAnnotationObject;
}

function lookup(
  pages: Record<number, PdfAnnotationObject[]>,
  toolFor: (a: PdfAnnotationObject) => Partial<AnnotationTool> | null,
): AppearanceLookup {
  const byUid: Record<string, { object: PdfAnnotationObject }> = {};
  const pageUids: Record<number, string[]> = {};
  for (const [page, list] of Object.entries(pages)) {
    pageUids[Number(page)] = list.map((a) => a.id);
    for (const a of list) byUid[a.id] = { object: a };
  }
  return {
    forDocument: () => ({ getState: () => ({ pages: pageUids, byUid }) }),
    findToolForAnnotation: (a: PdfAnnotationObject) => toolFor(a),
  } as unknown as AppearanceLookup;
}

function host() {
  const pending: Task<Map, PdfErrorReason>[] = [];
  const getPageAppearances = vi.fn(() => {
    const task = new Task<Map, PdfErrorReason>();
    pending.push(task);
    return task;
  });
  return {
    host: { getPageAppearances } as AppearanceHost,
    getPageAppearances,
    pending,
  };
}

const vector = {
  behavior: { useAppearanceStream: false },
} as Partial<AnnotationTool>;
const bitmap = {
  behavior: { useAppearanceStream: true },
} as Partial<AnnotationTool>;

function settle<T>(task: Task<T, PdfErrorReason>) {
  const seen = { resolved: undefined as T | undefined, failed: false };
  task.wait(
    (value) => {
      seen.resolved = value;
    },
    () => {
      seen.failed = true;
    },
  );
  return seen;
}

describe("installAppearanceGate", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("never reaches the engine for a page whose annotations all draw as vectors", () => {
    const { host: h, getPageAppearances } = host();
    installAppearanceGate(
      h,
      lookup(
        {
          0: [
            annotation("a", PdfAnnotationSubtype.POLYGON),
            annotation("b", PdfAnnotationSubtype.POLYLINE),
          ],
        },
        () => vector,
      ),
    );
    for (let step = 0; step < 30; step++) {
      const seen = settle(
        h.getPageAppearances(
          0,
          { scaleFactor: 1 + step * 0.1, dpr: 1.5 },
          "doc",
        ),
      );
      expect(seen.resolved).toEqual({});
    }
    vi.advanceTimersByTime(APPEARANCE_SETTLE_MS * 2);
    expect(getPageAppearances).not.toHaveBeenCalled();
  });

  it("treats stamps and links without a tool as vectors, and other untooled annotations as bitmaps", () => {
    const { host: h, getPageAppearances } = host();
    installAppearanceGate(
      h,
      lookup(
        {
          0: [
            annotation("s", PdfAnnotationSubtype.STAMP),
            annotation("l", PdfAnnotationSubtype.LINK),
          ],
          1: [annotation("c", PdfAnnotationSubtype.CARET)],
        },
        () => null,
      ),
    );
    h.getPageAppearances(0, { scaleFactor: 1 }, "doc");
    expect(getPageAppearances).not.toHaveBeenCalled();
    h.getPageAppearances(1, { scaleFactor: 1 }, "doc");
    expect(getPageAppearances).toHaveBeenCalledTimes(1);
  });

  it("asks the engine for a page it has not loaded yet", () => {
    const { host: h, getPageAppearances } = host();
    installAppearanceGate(
      h,
      lookup({}, () => vector),
    );
    h.getPageAppearances(4, { scaleFactor: 1 }, "doc");
    expect(getPageAppearances).toHaveBeenCalledTimes(1);
  });

  it("renders a bitmap page once per zoom glide, at the scale it settles on", () => {
    const { host: h, getPageAppearances, pending } = host();
    installAppearanceGate(
      h,
      lookup(
        { 0: [annotation("c", PdfAnnotationSubtype.POLYGON)] },
        () => bitmap,
      ),
    );

    const first = settle(
      h.getPageAppearances(0, { scaleFactor: 1, dpr: 1 }, "doc"),
    );
    expect(getPageAppearances).toHaveBeenCalledTimes(1);
    pending[0].resolve({ c: "at 1" });
    expect(first.resolved).toEqual({ c: "at 1" });

    const superseded = [];
    for (let step = 1; step <= 20; step++) {
      superseded.push(
        settle(
          h.getPageAppearances(
            0,
            { scaleFactor: 1 + step * 0.15, dpr: 1 },
            "doc",
          ),
        ),
      );
      vi.advanceTimersByTime(16);
    }
    expect(getPageAppearances).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(APPEARANCE_SETTLE_MS);
    expect(getPageAppearances).toHaveBeenCalledTimes(2);
    expect(getPageAppearances).toHaveBeenLastCalledWith(
      0,
      { scaleFactor: 4, dpr: 1 },
      "doc",
    );
    pending[1].resolve({ c: "at 4" });

    expect(superseded.at(-1)!.resolved).toEqual({ c: "at 4" });
    for (const seen of superseded.slice(0, -1)) {
      expect(seen.resolved).toBeUndefined();
      expect(seen.failed).toBe(false);
    }
  });

  it("drops a settled render that a later zoom overtakes", () => {
    const { host: h, getPageAppearances, pending } = host();
    installAppearanceGate(
      h,
      lookup(
        { 0: [annotation("c", PdfAnnotationSubtype.POLYGON)] },
        () => bitmap,
      ),
    );
    pending.length = 0;
    h.getPageAppearances(0, { scaleFactor: 1 }, "doc");
    pending[0].resolve({});

    const stale = settle(h.getPageAppearances(0, { scaleFactor: 2 }, "doc"));
    vi.advanceTimersByTime(APPEARANCE_SETTLE_MS);
    const fresh = settle(h.getPageAppearances(0, { scaleFactor: 3 }, "doc"));
    pending[1].resolve({ c: "at 2" });
    vi.advanceTimersByTime(APPEARANCE_SETTLE_MS);
    pending[2].resolve({ c: "at 3" });

    expect(getPageAppearances).toHaveBeenCalledTimes(3);
    expect(stale.resolved).toBeUndefined();
    expect(fresh.resolved).toEqual({ c: "at 3" });
  });

  it("re-asks at once when a remounted page requests the scale it already has", () => {
    const { host: h, getPageAppearances, pending } = host();
    installAppearanceGate(
      h,
      lookup(
        { 0: [annotation("c", PdfAnnotationSubtype.POLYGON)] },
        () => bitmap,
      ),
    );
    h.getPageAppearances(0, { scaleFactor: 2 }, "doc");
    pending[0].resolve({});
    h.getPageAppearances(0, { scaleFactor: 2 }, "doc");
    expect(getPageAppearances).toHaveBeenCalledTimes(2);
  });

  it("scans a page's tools once per change of its annotations or of the tool list", () => {
    const { host: h } = host();
    const state = {
      pages: { 0: ["a", "b"] } as Record<number, string[]>,
      byUid: {
        a: { object: annotation("a", PdfAnnotationSubtype.POLYGON) },
        b: { object: annotation("b", PdfAnnotationSubtype.POLYLINE) },
      } as Record<string, { object: PdfAnnotationObject }>,
    };
    let tools: unknown[] = [vector];
    const findToolForAnnotation = vi.fn(() => vector);
    installAppearanceGate(h, {
      forDocument: () => ({ getState: () => state }),
      findToolForAnnotation,
      getTools: () => tools,
    } as unknown as AppearanceLookup);

    for (let step = 0; step < 20; step++)
      h.getPageAppearances(0, { scaleFactor: 1 + step / 10 }, "doc");
    expect(findToolForAnnotation).toHaveBeenCalledTimes(2);

    state.byUid = { ...state.byUid };
    h.getPageAppearances(0, { scaleFactor: 3 }, "doc");
    expect(findToolForAnnotation).toHaveBeenCalledTimes(4);

    tools = [vector, bitmap];
    h.getPageAppearances(0, { scaleFactor: 3 }, "doc");
    expect(findToolForAnnotation).toHaveBeenCalledTimes(6);
  });

  it("puts the original method back", () => {
    const { host: h, getPageAppearances } = host();
    const restore = installAppearanceGate(
      h,
      lookup({}, () => vector),
    );
    restore();
    expect(h.getPageAppearances).toBe(getPageAppearances);
  });
});
