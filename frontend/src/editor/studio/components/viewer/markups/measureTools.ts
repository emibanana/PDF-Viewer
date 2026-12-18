import type { AnnotationCapability, AnnotationTool, HandlerFactory } from "@embedpdf/plugin-annotation";
import {
  PdfAnnotationBorderStyle,
  PdfAnnotationLineEnding,
  PdfAnnotationSubtype,
  type PdfAnnotationObject,
  type PdfPolygonAnnoObject,
  type Position,
} from "@embedpdf/models";
import { clickToClickLineHandler } from "@editor/components/viewer/clickToClickLineHandler";
import {
  MEASURE_TOOL_SPECS,
  isOwnMarkup,
  mergeMarkupCustom,
  markupKindOf,
  type CountSymbol,
  type MeasureToolSpec,
} from "@editor/services/markups/markupModel";
import { getMarkupsUiState } from "@editor/services/markups/markupsUiStore";
import { takeCutoutCommit } from "@editor/services/markups/cutoutStore";
import { polylineBounds } from "@editor/services/markups/curveEditing";
import { DEFAULT_DIMENSION_STYLE } from "@editor/services/markups/dimensionGeometry";
import { sampleControlPoints } from "@editor/services/markups/measureMath";
import { normalizeMarkupAnnotation } from "@editor/services/markups/markupContents";
import type { PageScale } from "@editor/services/markups/pageScaleStore";
import { pageTurnsOf } from "@editor/services/markups/pageTurns";
import {
  clearMeasureDraft,
  clearOrphanedMeasureDraft,
  getMeasureDraft,
  rectangleCorners,
  registerDraftCanceller,
  setMeasureDraft,
} from "@editor/services/markups/measureDraft";
import { clearSnapMarker, resolvePoint } from "@editor/services/markups/snapStore";

type ToolRegistry = Pick<AnnotationCapability, "getTool" | "addTool">;
type Handler = HandlerFactory<PdfAnnotationObject, string>;

const BASE_TOOL_ID: Partial<Record<PdfAnnotationSubtype, string>> = {
  [PdfAnnotationSubtype.LINE]: "line",
  [PdfAnnotationSubtype.POLYLINE]: "polyline",
  [PdfAnnotationSubtype.POLYGON]: "polygon",
};

const MEASURE_STROKE = "#e53935";
const MEASURE_FILL = "#ff8a80";
const MATCH_OWN = 20;
const MATCH_FOREIGN_DIMENSION = 15;

/**
 * Own markups match their tool by `custom.markup.kind`; a plain dimension annotation from
 * another program matches the tool its `/IT` and subtype stand for. Both outrank the plain
 * line, polyline and polygon tools, which score 1 to 10 for the same subtype.
 */
function matchScoreFor(spec: MeasureToolSpec) {
  return (annotation: PdfAnnotationObject): number => {
    if (markupKindOf(annotation) !== spec.kind) return 0;
    return isOwnMarkup(annotation) ? MATCH_OWN : MATCH_FOREIGN_DIMENSION;
  };
}

/** A Length is a dimension line: arrowheads at both ends, as Bluebeam and Acrobat draw one. */
const DIMENSION_ENDINGS = { start: PdfAnnotationLineEnding.ClosedArrow, end: PdfAnnotationLineEnding.ClosedArrow };

/** The dimension line, leaders and caption a new Length starts with: what Bluebeam's Length tool writes. */
const LENGTH_STYLE = {
  leader: DEFAULT_DIMENSION_STYLE.leader,
  extension: DEFAULT_DIMENSION_STYLE.extension,
  caption: DEFAULT_DIMENSION_STYLE.caption,
};

function defaultsFor(spec: MeasureToolSpec): Record<string, unknown> {
  const closed = spec.subtype === PdfAnnotationSubtype.POLYGON && spec.kind !== "count";
  return {
    ...(spec.kind === "length" ? { lineEndings: DIMENSION_ENDINGS } : {}),
    type: spec.subtype,
    intent: spec.intent,
    subject: spec.subject,
    strokeColor: MEASURE_STROKE,
    color: closed ? MEASURE_FILL : MEASURE_STROKE,
    opacity: closed ? 0.6 : 1,
    strokeWidth: spec.kind === "count" ? 0.5 : spec.kind === "length" ? DEFAULT_DIMENSION_STYLE.strokeWidth : 1,
    strokeStyle: PdfAnnotationBorderStyle.SOLID,
    custom: { markup: { v: 1, kind: spec.kind, ...(spec.kind === "length" ? LENGTH_STYLE : {}) } },
  };
}

/**
 * Turns the clicked points of a polyline into the spline (curve) or circular arc (arc) through
 * them, so the saved geometry draws as that shape in every viewer.
 */
function curveHandler(base: Handler, kind: "curve" | "arc"): Handler {
  return {
    annotationType: base.annotationType,
    create(context) {
      return base.create({
        ...context,
        onPreview: (state) => {
          const vertices = (state?.data as { vertices?: Position[]; strokeWidth?: number } | undefined)?.vertices;
          if (!state || !vertices) return context.onPreview(state);
          const sampled = sampleControlPoints(kind, vertices).points;
          const bounds = polylineBounds(sampled, (state.data as { strokeWidth?: number }).strokeWidth ?? 1);
          context.onPreview({ ...state, bounds, data: { ...state.data, vertices: sampled, rect: bounds } });
        },
        onCommit: (annotation, ctx) => {
          if (annotation.type !== PdfAnnotationSubtype.POLYLINE) return context.onCommit(annotation, ctx);
          const controlPoints = annotation.vertices.map(({ x, y }) => ({ x, y }));
          const vertices = sampleControlPoints(kind, controlPoints).points;
          context.onCommit(
            {
              ...annotation,
              vertices,
              rect: polylineBounds(vertices, annotation.strokeWidth),
              custom: mergeMarkupCustom(annotation.custom, { controlPoints }),
            },
            ctx,
          );
        },
      });
    },
  };
}

/** An angle is two rays from a vertex, an arc a start, a point on it and an end. */
const THREE_POINTS = 3;

/** Finishes the polyline on its third click. */
function threeClickHandler(base: Handler): Handler {
  return {
    annotationType: base.annotationType,
    create(context) {
      const inner = base.create(context);
      let clicks = 0;
      const reset = () => {
        clicks = 0;
      };
      return {
        ...inner,
        onClick(pos, evt, modeId) {
          inner.onClick?.(pos, evt, modeId);
          if (++clicks < THREE_POINTS) return;
          reset();
          inner.onDoubleClick?.(pos, evt, modeId);
        },
        onPointerCancel(pos, evt, modeId) {
          reset();
          inner.onPointerCancel?.(pos, evt, modeId);
        },
        onHandlerActiveStart(modeId) {
          reset();
          inner.onHandlerActiveStart?.(modeId);
        },
        onHandlerActiveEnd(modeId) {
          reset();
          inner.onHandlerActiveEnd?.(modeId);
        },
      };
    },
  };
}

/** Offsets from the checkmark's centre in a y-up page, in points: the shape Bluebeam draws for a count. */
const CHECKMARK: readonly Position[] = [
  { x: -9, y: -0.19 },
  { x: -6.96, y: 1.85 },
  { x: -2.44, y: -2.67 },
  { x: 6.96, y: 6.73 },
  { x: 9, y: 4.7 },
  { x: -2.44, y: -6.74 },
];

const COUNT_RADIUS = 7;

function regularPolygon(sides: number, radius: number, startDegrees: number): Position[] {
  return Array.from({ length: sides }, (_, index) => {
    const angle = ((startDegrees + (index * 360) / sides) * Math.PI) / 180;
    return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
  });
}

/** A plus turned 45°, as a closed outline so it fills and selects like the other symbols. */
function crossOutline(radius: number, arm: number): Position[] {
  const plus: Position[] = [
    { x: arm, y: radius },
    { x: arm, y: arm },
    { x: radius, y: arm },
    { x: radius, y: -arm },
    { x: arm, y: -arm },
    { x: arm, y: -radius },
    { x: -arm, y: -radius },
    { x: -arm, y: -arm },
    { x: -radius, y: -arm },
    { x: -radius, y: arm },
    { x: -arm, y: arm },
    { x: -arm, y: radius },
  ];
  const turn = Math.SQRT1_2;
  return plus.map(({ x, y }) => ({ x: (x - y) * turn, y: (x + y) * turn }));
}

/** Outline of each count symbol around its centre in a y-up page, in points. */
export const COUNT_SHAPES: Record<CountSymbol, readonly Position[]> = {
  check: CHECKMARK,
  circle: regularPolygon(16, COUNT_RADIUS, 0),
  square: regularPolygon(4, COUNT_RADIUS * Math.SQRT2 * 0.8, 45),
  triangle: regularPolygon(3, COUNT_RADIUS * 1.15, 90),
  diamond: regularPolygon(4, COUNT_RADIUS * 1.1, 90),
  cross: crossOutline(COUNT_RADIUS, 1.6),
};

/** One click drops one count symbol (the one picked in the Measure panel); the save pass totals them per page and subject. */
function countHandler(base: Handler): Handler {
  return {
    annotationType: base.annotationType,
    create(context) {
      return {
        onClick(pos, evt) {
          if (evt.metaKey || evt.ctrlKey) return;
          const tool = context.getTool();
          if (!tool) return;
          const defaults = tool.defaults as Record<string, unknown>;
          const strokeWidth = typeof defaults.strokeWidth === "number" ? defaults.strokeWidth : 0.5;
          const symbol = getMarkupsUiState().countSymbol;
          const vertices = COUNT_SHAPES[symbol].map(({ x, y }) => ({ x: pos.x + x, y: pos.y - y }));
          const xs = vertices.map((v) => v.x);
          const ys = vertices.map((v) => v.y);
          const pad = strokeWidth / 2;
          const left = Math.min(...xs) - pad;
          const top = Math.min(...ys) - pad;
          const rect = {
            origin: { x: left, y: top },
            size: { width: Math.max(...xs) + pad - left, height: Math.max(...ys) + pad - top },
          };
          const annotation = {
            ...defaults,
            type: PdfAnnotationSubtype.POLYGON,
            id: crypto.randomUUID(),
            pageIndex: context.pageIndex,
            created: new Date(),
            vertices,
            rect,
            contents: "1",
            custom: mergeMarkupCustom(defaults.custom, { symbol }),
            flags: defaults.flags ?? ["print"],
          } as unknown as PdfPolygonAnnoObject;
          context.onCommit(annotation);
        },
      };
    },
  };
}

/** Stand-ins for the arguments of the cancel call that makes a handler drop a half-drawn shape; none of the handlers reads them. */
const NO_EVENT = {} as Parameters<NonNullable<ReturnType<Handler["create"]>["onPointerCancel"]>>[1];
const ORIGIN = { x: 0, y: 0 };

/**
 * Takes over the live preview of a measurement: the plugin would draw its own thick red shape,
 * which is replaced by the thin indicator the page overlay draws from the draft store. Also
 * gives Esc a way in: the registered canceller makes the wrapped handler forget its points, so
 * nothing is left behind as a ghost. Must sit directly on the plugin handler so it sees the
 * raw points (a curve's control points, not its sampled spline).
 */
function draftedHandler(base: Handler, kind: MeasureToolSpec["kind"], toolId: string): Handler {
  return {
    annotationType: base.annotationType,
    create(context) {
      clearOrphanedMeasureDraft(context.pageIndex);
      const publish: typeof context.onPreview = (state) => {
        if (!state) {
          clearMeasureDraft(context.pageIndex);
          context.onPreview(null);
          return;
        }
        const data = state.data as {
          linePoints?: { start: Position; end: Position };
          vertices?: Position[];
          currentVertex?: Position;
        };
        let placed: Position[] = [];
        let cursor: Position | null = null;
        if (data.linePoints) {
          placed = [data.linePoints.start];
          cursor = data.linePoints.end;
        } else if (data.vertices && data.currentVertex) {
          placed = base.annotationType === PdfAnnotationSubtype.POLYGON ? data.vertices : data.vertices.slice(0, -1);
          cursor = data.currentVertex;
        }
        if (placed.length === 0) return;
        const last = placed[placed.length - 1];
        setMeasureDraft({
          pageIndex: context.pageIndex,
          kind,
          placed: placed.map(({ x, y }) => ({ x, y })),
          cursor: cursor ? { x: cursor.x, y: cursor.y } : null,
          rectangle: false,
          anchor: { x: last.x, y: last.y },
        });
      };
      const inner = base.create({ ...context, onPreview: publish });
      return {
        ...inner,
        onHandlerActiveEnd(modeId) {
          inner.onPointerCancel?.(ORIGIN, NO_EVENT, toolId);
          clearMeasureDraft(context.pageIndex);
          inner.onHandlerActiveEnd?.(modeId);
        },
      };
    },
  };
}

/** A press that moves this far on screen starts a rectangle instead of placing a point. */
const DRAG_START_PX = 5;
/** A rectangle with a side shorter than this, in page points, is a slip of the hand, not an area. */
const MIN_RECTANGLE = 2;

/**
 * Press, drag, release draws an area as a rectangle, as in Bluebeam; Shift makes it a square. A
 * press that does not move stays an ordinary click. Not while a polygon is half drawn: then the
 * press belongs to that polygon.
 */
function dragRectangleHandler(base: Handler, kind: MeasureToolSpec["kind"]): Handler {
  return {
    annotationType: base.annotationType,
    create(context) {
      const inner = base.create(context);
      let down: Position | null = null;
      let dragging = false;
      let swallowClick = false;
      const reset = () => {
        down = null;
        dragging = false;
      };
      const clampToPage = (pos: Position): Position => ({
        x: Math.min(Math.max(pos.x, 0), context.pageSize.width),
        y: Math.min(Math.max(pos.y, 0), context.pageSize.height),
      });
      const polygonInProgress = () => {
        const draft = getMeasureDraft();
        return !!draft && draft.pageIndex === context.pageIndex && !draft.rectangle && draft.placed.length > 0;
      };
      const commit = (vertices: Position[]) => {
        const tool = context.getTool();
        if (!tool) return;
        const defaults = tool.defaults as Record<string, unknown>;
        const strokeWidth = typeof defaults.strokeWidth === "number" ? defaults.strokeWidth : 1;
        const xs = vertices.map((v) => v.x);
        const ys = vertices.map((v) => v.y);
        const pad = strokeWidth / 2;
        const left = Math.min(...xs) - pad;
        const top = Math.min(...ys) - pad;
        const rect = {
          origin: { x: left, y: top },
          size: { width: Math.max(...xs) + pad - left, height: Math.max(...ys) + pad - top },
        };
        context.onCommit({
          ...defaults,
          type: PdfAnnotationSubtype.POLYGON,
          id: crypto.randomUUID(),
          pageIndex: context.pageIndex,
          created: new Date(),
          vertices,
          rect,
          flags: defaults.flags ?? ["print"],
        } as unknown as PdfPolygonAnnoObject);
      };
      return {
        ...inner,
        onPointerDown(pos, evt) {
          swallowClick = false;
          if (polygonInProgress()) return;
          down = clampToPage(pos);
          dragging = false;
          evt.setPointerCapture?.();
        },
        onPointerMove(pos, evt, modeId) {
          if (!down) return inner.onPointerMove?.(pos, evt, modeId);
          if (!dragging && Math.hypot(pos.x - down.x, pos.y - down.y) * context.scale >= DRAG_START_PX) dragging = true;
          if (!dragging) return inner.onPointerMove?.(pos, evt, modeId);
          setMeasureDraft({
            pageIndex: context.pageIndex,
            kind,
            placed: rectangleCorners(down, clampToPage(pos), !!evt.shiftKey),
            cursor: null,
            rectangle: true,
            anchor: null,
          });
        },
        onPointerUp(pos, evt) {
          if (!down) return;
          const vertices = dragging ? rectangleCorners(down, clampToPage(pos), !!evt.shiftKey) : null;
          reset();
          evt.releasePointerCapture?.();
          if (!vertices) return;
          swallowClick = true;
          clearMeasureDraft(context.pageIndex);
          const width = Math.abs(vertices[2].x - vertices[0].x);
          const height = Math.abs(vertices[2].y - vertices[0].y);
          if (width >= MIN_RECTANGLE && height >= MIN_RECTANGLE) commit(vertices);
        },
        onClick(pos, evt, modeId) {
          if (swallowClick) {
            swallowClick = false;
            return;
          }
          inner.onClick?.(pos, evt, modeId);
        },
        onPointerCancel(pos, evt, modeId) {
          reset();
          clearMeasureDraft(context.pageIndex);
          inner.onPointerCancel?.(pos, evt, modeId);
        },
        onHandlerActiveEnd(modeId) {
          reset();
          inner.onHandlerActiveEnd?.(modeId);
        },
      };
    },
  };
}

/** The second click of a double-click lands within this long after the first (Windows' default double-click time is 500 ms). */
const DOUBLE_CLICK_MS = 450;
/** ...and within this many screen pixels of it. */
const DOUBLE_CLICK_PX = 6;

/**
 * A double-click that finishes a shape is not a click that starts the next one. A tool that
 * completes on a single click (a line's second point, an angle's third, a count) has already
 * committed on the first click of the pair, so the second one, close to it in time and place, is
 * swallowed instead of opening a new shape on top of the finished one.
 */
function doubleClickTolerantHandler(base: Handler): Handler {
  return {
    annotationType: base.annotationType,
    create(context) {
      let committedAt: { time: number; pos: Position } | null = null;
      let lastPos: Position | null = null;
      let swallowing = false;
      const inner = base.create({
        ...context,
        onCommit: (annotation, ctx) => {
          if (lastPos) committedAt = { time: performance.now(), pos: lastPos };
          context.onCommit(annotation, ctx);
        },
      });
      const secondOfPair = (pos: Position) =>
        !!committedAt &&
        performance.now() - committedAt.time < DOUBLE_CLICK_MS &&
        Math.hypot(pos.x - committedAt.pos.x, pos.y - committedAt.pos.y) * context.scale <= DOUBLE_CLICK_PX;
      return {
        ...inner,
        onPointerDown(pos, evt, modeId) {
          lastPos = pos;
          swallowing = secondOfPair(pos);
          if (!swallowing) inner.onPointerDown?.(pos, evt, modeId);
        },
        onPointerMove(pos, evt, modeId) {
          lastPos = pos;
          inner.onPointerMove?.(pos, evt, modeId);
        },
        onPointerUp(pos, evt, modeId) {
          lastPos = pos;
          if (!swallowing) inner.onPointerUp?.(pos, evt, modeId);
        },
        onClick(pos, evt, modeId) {
          lastPos = pos;
          if (swallowing) {
            swallowing = false;
            return;
          }
          inner.onClick?.(pos, evt, modeId);
        },
        onPointerCancel(pos, evt, modeId) {
          swallowing = false;
          committedAt = null;
          inner.onPointerCancel?.(pos, evt, modeId);
        },
      };
    },
  };
}

/**
 * While a cutout is being added to an area or volume, the shape this tool finishes becomes a
 * hole in that markup instead of a markup of its own.
 */
function cutoutHandler(base: Handler): Handler {
  return {
    annotationType: base.annotationType,
    create(context) {
      return base.create({
        ...context,
        onCommit: (annotation, ctx) => {
          if (takeCutoutCommit(context.pageIndex, annotation)) return;
          context.onCommit(annotation, ctx);
        },
      });
    },
  };
}

/** Fills `/Contents` and the default wall height or slab depth into the annotation as it is created, so creation stays one undo step. */
function measuredHandler(base: Handler, getPageScale: MeasureScaleLookup): Handler {
  return {
    annotationType: base.annotationType,
    create(context) {
      return base.create({
        ...context,
        onCommit: (annotation, ctx) =>
          context.onCommit(
            normalizeMarkupAnnotation(annotation, getPageScale(context.pageIndex), { turns: pageTurnsOf(context.pageIndex) }),
            ctx,
          ),
      });
    },
  };
}

/**
 * Puts every pointer position where the next point should land. Holding Shift keeps it
 * horizontal or vertical from the previous point; otherwise it is pulled onto the page content,
 * and holding Alt places it exactly where the pointer is.
 */
function snappedHandler(base: Handler, toolId: string): Handler {
  return {
    annotationType: base.annotationType,
    create(context) {
      const inner = base.create(context);
      registerDraftCanceller(`${context.pageIndex}:${toolId}`, () => inner.onPointerCancel?.(ORIGIN, NO_EVENT, toolId));
      type Event = Parameters<NonNullable<typeof inner.onClick>>[1];
      type Listener = (pos: Position, evt: Event, modeId: string) => void;
      const place = (pos: Position, evt: Event): Position => {
        const draft = getMeasureDraft();
        const anchor = draft?.pageIndex === context.pageIndex ? draft.anchor : null;
        return resolvePoint(context.pageIndex, pos, anchor, evt);
      };
      const placed = (original: Listener | undefined): Listener | undefined =>
        original && ((pos, evt, modeId) => original.call(inner, place(pos, evt), evt, modeId));
      return {
        ...inner,
        onPointerDown: placed(inner.onPointerDown),
        onPointerUp: placed(inner.onPointerUp),
        onPointerMove: placed(inner.onPointerMove) ?? ((pos, evt) => void place(pos, evt)),
        onClick: placed(inner.onClick),
        onDoubleClick: placed(inner.onDoubleClick),
        onPointerLeave(pos, evt, modeId) {
          clearSnapMarker();
          inner.onPointerLeave?.(pos, evt, modeId);
        },
        onHandlerActiveEnd(modeId) {
          clearSnapMarker();
          inner.onHandlerActiveEnd?.(modeId);
        },
      };
    },
  };
}

export type MeasureScaleLookup = (pageIndex: number) => PageScale | null;

function buildTool(spec: MeasureToolSpec, base: AnnotationTool, getPageScale: MeasureScaleLookup): AnnotationTool {
  const baseHandler = base.pointerHandler as Handler;
  const drafted = spec.kind === "count" ? baseHandler : draftedHandler(baseHandler, spec.kind, spec.id);
  const isLine = spec.kind === "length" || spec.kind === "line";
  let handler = isLine ? clickToClickLineHandler(drafted) : drafted;
  if (spec.kind === "area" || spec.kind === "volume") handler = cutoutHandler(dragRectangleHandler(handler, spec.kind));
  if (spec.kind === "curve") handler = curveHandler(handler, "curve");
  if (spec.kind === "arc") handler = curveHandler(threeClickHandler(handler), "arc");
  if (spec.kind === "angle") handler = threeClickHandler(handler);
  if (spec.kind === "count") handler = countHandler(handler);
  return {
    ...base,
    id: spec.id,
    name: spec.subject,
    labelKey: undefined,
    matchScore: matchScoreFor(spec),
    defaults: defaultsFor(spec),
    interaction: { ...base.interaction, cursor: "none" },
    // Vector, not the appearance stream: these tools also claim foreign takeoff markups, often
    // hundreds per page, and the plugin re-rasterises every appearance at each zoom step.
    behavior: { deactivateToolAfterCreate: false, selectAfterCreate: true, useAppearanceStream: false },
    clickBehavior: undefined,
    pointerHandler: snappedHandler(measuredHandler(doubleClickTolerantHandler(handler), getPageScale), spec.id),
  };
}

/**
 * Adds the six measurement tools to the annotation plugin, each built on the plugin's own line,
 * polyline or polygon tool so selection, move, vertex editing and undo behave the same. Safe to
 * call again: tools that exist are left as they are, with their defaults.
 *
 * `getPageScale` is read at the moment a markup is committed, so a new markup carries its value
 * on the page's current scale.
 */
export function registerMeasureTools(api: ToolRegistry, getPageScale: MeasureScaleLookup): void {
  for (const spec of MEASURE_TOOL_SPECS) {
    if (api.getTool(spec.id)) continue;
    const base = api.getTool(BASE_TOOL_ID[spec.subtype] ?? "");
    if (!base?.pointerHandler) continue;
    api.addTool(buildTool(spec, base, getPageScale));
  }
}
