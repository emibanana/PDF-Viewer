import { afterEach, describe, expect, it, vi } from "vitest";
import { PdfAnnotationSubtype } from "@embedpdf/models";
import type { AnnotationTool } from "@embedpdf/plugin-annotation";
import { cancelMeasureDraft, getMeasureDraft, resetMeasureDraftForTests } from "../../../services/markups/measureDraft";
import { resetSnapForTests } from "../../../services/markups/snapStore";
import { registerMeasureTools } from "./measureTools";

type Pos = { x: number; y: number };
type Evt = { shiftKey?: boolean; altKey?: boolean; setPointerCapture?: () => void; releasePointerCapture?: () => void };
type Handlers = Record<string, ((pos: Pos, evt: Evt, mode: string) => void) | undefined>;

/** The plugin's polygon handler in miniature: clicks add vertices, preview follows, cancel forgets. */
function fakePolygon(): AnnotationTool {
  return {
    id: "polygon",
    name: "polygon",
    matchScore: () => 0,
    interaction: { exclusive: false, cursor: "crosshair" },
    defaults: { strokeWidth: 2 },
    pointerHandler: {
      annotationType: PdfAnnotationSubtype.POLYGON,
      create(context: { onPreview: (state: unknown) => void; onCommit: (annotation: unknown) => void }) {
        let vertices: Pos[] = [];
        const preview = (current: Pos) => context.onPreview({ data: { vertices, currentVertex: current } });
        return {
          onClick: (pos: Pos) => {
            vertices = [...vertices, pos];
            preview(pos);
          },
          onDoubleClick: () => {
            context.onCommit({ type: PdfAnnotationSubtype.POLYGON, vertices, strokeWidth: 2 });
            vertices = [];
            context.onPreview(null);
          },
          onPointerMove: (pos: Pos) => {
            if (vertices.length) preview(pos);
          },
          onPointerCancel: () => {
            vertices = [];
            context.onPreview(null);
          },
        };
      },
    },
  } as unknown as AnnotationTool;
}

function setup(toolId: string) {
  const tools = new Map<string, AnnotationTool>([["polygon", fakePolygon()]]);
  registerMeasureTools({ getTool: (id) => tools.get(id), addTool: (tool) => void tools.set(tool.id, tool) }, () => null);
  const onCommit = vi.fn();
  const onPreview = vi.fn();
  const tool = tools.get(toolId) as AnnotationTool;
  const handlers = (tool.pointerHandler as unknown as { create: (context: unknown) => Handlers }).create({
    pageIndex: 0,
    pageSize: { width: 500, height: 500 },
    scale: 1,
    onCommit,
    onPreview,
    getTool: () => tool,
  });
  const fire = (name: string, pos: Pos, evt: Evt = {}) => handlers[name]?.(pos, evt, toolId);
  return { fire, onCommit, onPreview };
}

afterEach(() => {
  resetMeasureDraftForTests();
  resetSnapForTests();
});

describe("drawing an area", () => {
  it("draws a rectangle when the press is dragged, and the click after the release is ignored", () => {
    const { fire, onCommit, onPreview } = setup("measureArea");
    fire("onPointerDown", { x: 10, y: 10 });
    fire("onPointerMove", { x: 60, y: 40 });
    expect(getMeasureDraft()).toMatchObject({ rectangle: true, kind: "area" });
    expect(getMeasureDraft()?.placed).toHaveLength(4);
    fire("onPointerUp", { x: 60, y: 40 });
    expect(onCommit).toHaveBeenCalledTimes(1);
    const committed = onCommit.mock.calls[0][0] as { vertices: Pos[]; type: number };
    expect(committed.type).toBe(PdfAnnotationSubtype.POLYGON);
    expect(committed.vertices).toEqual([
      { x: 10, y: 10 },
      { x: 60, y: 10 },
      { x: 60, y: 40 },
      { x: 10, y: 40 },
    ]);
    expect(getMeasureDraft()).toBeNull();
    fire("onClick", { x: 60, y: 40 });
    expect(getMeasureDraft()).toBeNull();
    expect(onPreview).not.toHaveBeenCalledWith(expect.objectContaining({ data: expect.anything() }));
  });

  it("makes a square while Shift is held", () => {
    const { fire, onCommit } = setup("measureArea");
    fire("onPointerDown", { x: 0, y: 0 });
    fire("onPointerMove", { x: 50, y: 20 }, { shiftKey: true });
    fire("onPointerUp", { x: 50, y: 20 }, { shiftKey: true });
    const vertices = (onCommit.mock.calls[0][0] as { vertices: Pos[] }).vertices;
    expect(vertices[2]).toEqual({ x: 50, y: 50 });
  });

  it("treats a press that barely moves as a click that places a point", () => {
    const { fire, onCommit } = setup("measureArea");
    fire("onPointerDown", { x: 10, y: 10 });
    fire("onPointerUp", { x: 11, y: 10 });
    fire("onClick", { x: 11, y: 10 });
    expect(onCommit).not.toHaveBeenCalled();
    expect(getMeasureDraft()).toMatchObject({ rectangle: false, placed: [{ x: 11, y: 10 }] });
  });

  it("does not turn a drag into a rectangle while a polygon is half drawn", () => {
    const { fire } = setup("measureArea");
    fire("onClick", { x: 10, y: 10 });
    fire("onPointerDown", { x: 20, y: 20 });
    fire("onPointerMove", { x: 90, y: 90 });
    expect(getMeasureDraft()?.rectangle).toBe(false);
  });

  it("keeps the next point orthogonal to the last while Shift is held", () => {
    const { fire } = setup("measureArea");
    fire("onClick", { x: 10, y: 10 });
    fire("onPointerMove", { x: 80, y: 14 }, { shiftKey: true });
    expect(getMeasureDraft()?.cursor).toEqual({ x: 80, y: 10 });
    fire("onPointerMove", { x: 12, y: 70 }, { shiftKey: true });
    expect(getMeasureDraft()?.cursor).toEqual({ x: 10, y: 70 });
    fire("onPointerMove", { x: 80, y: 14 });
    expect(getMeasureDraft()?.cursor).toEqual({ x: 80, y: 14 });
  });

  it("leaves nothing behind when Esc cancels the shape, and the next click starts afresh", () => {
    const { fire, onCommit } = setup("measureArea");
    fire("onClick", { x: 10, y: 10 });
    fire("onClick", { x: 50, y: 10 });
    expect(getMeasureDraft()?.placed).toHaveLength(2);
    expect(cancelMeasureDraft()).toBe(true);
    expect(getMeasureDraft()).toBeNull();
    fire("onPointerMove", { x: 70, y: 70 });
    expect(getMeasureDraft()).toBeNull();
    fire("onClick", { x: 5, y: 5 });
    fire("onDoubleClick", { x: 5, y: 5 });
    expect((onCommit.mock.calls[0][0] as { vertices: Pos[] }).vertices).toEqual([{ x: 5, y: 5 }]);
  });

  it("clears the indicator when the tool is deactivated mid-shape", () => {
    const { fire } = setup("measureArea");
    fire("onClick", { x: 10, y: 10 });
    expect(getMeasureDraft()).not.toBeNull();
    fire("onHandlerActiveEnd", { x: 0, y: 0 });
    expect(getMeasureDraft()).toBeNull();
  });
});
