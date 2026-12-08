import { afterEach, describe, expect, it, vi } from "vitest";
import { PdfAnnotationSubtype } from "@embedpdf/models";
import type { PdfAnnotationObject, Position } from "@embedpdf/models";
import {
  installOrthogonalEditing,
  orthogonalPoint,
  orthogonalVertexEdit,
  type DragEditHost,
} from "@editor/components/viewer/orthogonalAnnotationEdit";

const polygon = (vertices: Position[], type = PdfAnnotationSubtype.POLYGON) =>
  ({ id: "p", type, vertices }) as unknown as PdfAnnotationObject;

const shift = (down: boolean) =>
  window.dispatchEvent(
    new KeyboardEvent(down ? "keydown" : "keyup", {
      key: "Shift",
      shiftKey: down,
    }),
  );

describe("orthogonal markup editing", () => {
  afterEach(() => {
    shift(false);
  });

  it("flattens a dragged line end against the other end", () => {
    const line = {
      type: PdfAnnotationSubtype.LINE,
      linePoints: { start: { x: 10, y: 10 }, end: { x: 100, y: 50 } },
    } as unknown as PdfAnnotationObject;

    const result = orthogonalVertexEdit(line, {
      linePoints: { start: { x: 10, y: 10 }, end: { x: 120, y: 18 } },
    });

    expect(result).toEqual({
      linePoints: { start: { x: 10, y: 10 }, end: { x: 120, y: 10 } },
    });
  });

  it("snaps a polygon corner square to both neighbours when close", () => {
    const before = [
      { x: 0, y: 0 },
      { x: 90, y: 20 },
      { x: 100, y: 100 },
      { x: 0, y: 100 },
    ];
    const after = [before[0], { x: 97, y: 4 }, before[2], before[3]];

    const result = orthogonalVertexEdit(polygon(before), {
      vertices: after,
    }) as { vertices: Position[] };

    expect(result.vertices[1]).toEqual({ x: 100, y: 0 });
  });

  it("uses only the one neighbour of a polyline end", () => {
    const before = [
      { x: 0, y: 0 },
      { x: 50, y: 50 },
      { x: 90, y: 90 },
    ];
    const after = [before[0], before[1], { x: 55, y: 130 }];

    const result = orthogonalVertexEdit(
      polygon(before, PdfAnnotationSubtype.POLYLINE),
      {
        vertices: after,
      },
    ) as { vertices: Position[] };

    expect(result.vertices[2]).toEqual({ x: 50, y: 130 });
  });

  it("squares to the page, not to a rotated markup's own axes", () => {
    const point = orthogonalPoint({ x: 10, y: -9 }, [{ x: 0, y: 0 }], 45);

    expect(point.x).toBeCloseTo(9.5);
    expect(point.y).toBeCloseTo(-9.5);
  });

  it("constrains the plugin's moves and point edits only while Shift is held", () => {
    const updateDrag = vi.fn((_id: string, delta: Position) => delta);
    const transformAnnotation = vi.fn(
      (_a: PdfAnnotationObject, options: { changes: object }) =>
        options.changes,
    );
    const host = { updateDrag, transformAnnotation } as unknown as DragEditHost;
    installOrthogonalEditing(host);

    expect(host.updateDrag("d", { x: 30, y: 5 })).toEqual({ x: 30, y: 5 });
    shift(true);
    expect(host.updateDrag("d", { x: 30, y: 5 })).toEqual({ x: 30, y: 0 });
    expect(host.updateDrag("d", { x: 4, y: -9 })).toEqual({ x: 0, y: -9 });

    const resize = { type: "resize", changes: {} };
    host.transformAnnotation(polygon([]), resize);
    expect(transformAnnotation).toHaveBeenLastCalledWith(polygon([]), resize);
  });
});
