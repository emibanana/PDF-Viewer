import type { AnnotationCapability, AnnotationTool, HandlerFactory } from "@embedpdf/plugin-annotation";
import {
  PdfAnnotationBorderStyle,
  PdfAnnotationLineEnding,
  PdfAnnotationReplyType,
  PdfAnnotationSubtype,
  PdfStandardFont,
  PdfTextAlignment,
  PdfVerticalAlignment,
  uuidV4,
  type PdfAnnotationObject,
  type PdfSquareAnnoObject,
} from "@embedpdf/models";
import { addAnnotation, disarmTool, updateMarkups } from "@editor/services/markups/markupController";
import { pageTurnsOf } from "@editor/services/markups/pageTurns";
import {
  CLOUD_PLUS_COLOR,
  CLOUD_PLUS_SUBJECT,
  CLOUD_TOOL_SPECS,
  calloutGeometry,
  cloudVertices,
  DEFAULT_CLOUD_INTENSITY,
  isCloudAnnotation,
  type CalloutRect,
  type CloudPoint,
  type CloudToolSpec,
} from "@editor/services/markups/cloudModel";

type ToolRegistry = Pick<AnnotationCapability, "getTool" | "addTool">;

const CLOUD_STROKE = "#e53935";
const MATCH_CLOUD = 12;

type Handler = HandlerFactory<PdfAnnotationObject, string>;

/**
 * Cloud+ in three beats: drag the cloud's rectangle, move the pointer to pull the leader and text
 * box into place, click to fix them. The drag is the square tool's own, so it previews and clamps
 * the same; its commit is turned into Revu's cloud (a four-corner polygon) and the leader stage
 * takes over until the click, or until the tool is put down, which keeps the cloud on its own.
 */
function cloudPlusHandler(base: Handler): Handler {
  return {
    annotationType: base.annotationType,
    create(context) {
      let pending: { inner: CalloutRect; polygonId: string } | null = null;
      let pressed = false;

      const clamp = (pos: CloudPoint): CloudPoint => ({
        x: Math.min(Math.max(pos.x, 0), context.pageSize.width),
        y: Math.min(Math.max(pos.y, 0), context.pageSize.height),
      });

      const cancel = () => {
        pending = null;
        pressed = false;
        context.onPreview(null);
      };

      const begin = (square: PdfSquareAnnoObject) => {
        const pad = square.rectangleDifferences;
        const inner: CalloutRect = pad
          ? {
              origin: { x: square.rect.origin.x + pad.left, y: square.rect.origin.y + pad.top },
              size: {
                width: square.rect.size.width - pad.left - pad.right,
                height: square.rect.size.height - pad.top - pad.bottom,
              },
            }
          : square.rect;
        const polygonId = uuidV4();
        const added = addAnnotation(context.pageIndex, {
          type: PdfAnnotationSubtype.POLYGON,
          intent: "PolygonCloud",
          id: polygonId,
          pageIndex: context.pageIndex,
          created: new Date(),
          subject: CLOUD_PLUS_SUBJECT,
          rect: square.rect,
          rectangleDifferences: square.rectangleDifferences,
          vertices: cloudVertices(inner),
          color: "transparent",
          strokeColor: square.strokeColor,
          strokeWidth: square.strokeWidth,
          strokeStyle: square.strokeStyle,
          opacity: square.opacity,
          cloudyBorderIntensity: square.cloudyBorderIntensity,
        });
        if (added) pending = { inner, polygonId };
      };

      const drawing = base.create({
        ...context,
        onCommit: (annotation) => {
          if (annotation.type === PdfAnnotationSubtype.SQUARE) begin(annotation);
        },
      });

      const turns = pageTurnsOf(context.pageIndex);
      const calloutFor = (pos: CloudPoint) => (pending ? calloutGeometry(pending.inner, clamp(pos), turns) : null);

      const finish = (pos: CloudPoint) => {
        const layout = calloutFor(pos);
        if (!pending || !layout) return;
        const { polygonId } = pending;
        const textId = uuidV4();
        // onCommit, not addAnnotation: only a tool commit can open the new text box for typing.
        context.onCommit({
          type: PdfAnnotationSubtype.FREETEXT,
          intent: "FreeTextCallout",
          id: textId,
          pageIndex: context.pageIndex,
          created: new Date(),
          subject: CLOUD_PLUS_SUBJECT,
          custom: {
            textBox: {
              turn: turns * 90,
              colour: CLOUD_PLUS_COLOR,
              size: 12,
              margin: 1,
            },
          },
          contents: "",
          rect: layout.rect,
          rectangleDifferences: layout.rectangleDifferences,
          calloutLine: layout.calloutLine,
          lineEnding: PdfAnnotationLineEnding.None,
          fontFamily: PdfStandardFont.Helvetica,
          fontSize: 12,
          fontColor: CLOUD_PLUS_COLOR,
          strokeColor: CLOUD_PLUS_COLOR,
          strokeWidth: 1,
          color: "transparent",
          opacity: 1,
          textAlign: PdfTextAlignment.Left,
          verticalAlign: PdfVerticalAlignment.Top,
        });
        updateMarkups([
          {
            pageIndex: context.pageIndex,
            id: polygonId,
            patch: { inReplyToId: textId, replyType: PdfAnnotationReplyType.Group },
          },
        ]);
        disarmTool();
        cancel();
      };

      return {
        ...drawing,
        onPointerDown: (pos, evt, modeId) => {
          if (!pending) drawing.onPointerDown?.(pos, evt, modeId);
          else pressed = true;
        },
        onPointerMove: (pos, evt, modeId) => {
          const layout = calloutFor(pos);
          if (!layout) {
            drawing.onPointerMove?.(pos, evt, modeId);
            return;
          }
          context.onPreview({
            type: PdfAnnotationSubtype.FREETEXT,
            bounds: layout.rect,
            data: {
              rect: layout.rect,
              calloutLine: layout.calloutLine,
              textBox: layout.textBox,
              lineEnding: PdfAnnotationLineEnding.None,
              strokeColor: CLOUD_PLUS_COLOR,
              strokeWidth: 1,
              color: "transparent",
              fontColor: CLOUD_PLUS_COLOR,
              fontSize: 12,
              fontFamily: PdfStandardFont.Helvetica,
            },
          });
        },
        onPointerUp: (pos, evt, modeId) => {
          if (!pending) drawing.onPointerUp?.(pos, evt, modeId);
          else if (pressed) finish(pos);
        },
        onPointerLeave: (pos, evt, modeId) => {
          if (pending) context.onPreview(null);
          else drawing.onPointerLeave?.(pos, evt, modeId);
        },
        onPointerCancel: (pos, evt, modeId) => {
          cancel();
          drawing.onPointerCancel?.(pos, evt, modeId);
        },
        onHandlerActiveEnd: (modeId) => {
          cancel();
          drawing.onHandlerActiveEnd?.(modeId);
        },
      };
    },
  };
}

function buildTool(spec: CloudToolSpec, base: AnnotationTool): AnnotationTool {
  return {
    ...base,
    id: spec.id,
    name: spec.subject,
    labelKey: undefined,
    // Cloud+ matches nothing: an existing cloud belongs to the plain rectangle tool, so the two never tie.
    matchScore: (annotation: PdfAnnotationObject) =>
      !spec.callout &&
      isCloudAnnotation(annotation as Parameters<typeof isCloudAnnotation>[0]) &&
      annotation.type === spec.subtype
        ? MATCH_CLOUD
        : 0,
    defaults: {
      type: spec.subtype,
      subject: spec.subject,
      color: "transparent",
      strokeColor: spec.callout ? CLOUD_PLUS_COLOR : CLOUD_STROKE,
      opacity: 1,
      strokeWidth: spec.callout ? 1 : 2,
      strokeStyle: PdfAnnotationBorderStyle.SOLID,
      cloudyBorderIntensity: DEFAULT_CLOUD_INTENSITY,
    },
    interaction: { ...base.interaction, cursor: "crosshair" },
    behavior: {
      deactivateToolAfterCreate: false,
      selectAfterCreate: true,
      editAfterCreate: !!spec.callout,
      useAppearanceStream: false,
    },
    clickBehavior: undefined,
    pointerHandler: spec.callout ? cloudPlusHandler(base.pointerHandler as Handler) : base.pointerHandler,
  };
}

/**
 * Adds the cloud tools, each built on the plugin's square, circle or polygon tool so drawing,
 * selection, resizing and undo behave the same; the plugin and the PDF engine already draw and
 * save a scalloped border when `cloudyBorderIntensity` is set. Safe to call again: tools that
 * exist are left as they are.
 */
export function registerCloudTools(api: ToolRegistry): void {
  for (const spec of CLOUD_TOOL_SPECS) {
    if (api.getTool(spec.id)) continue;
    const base = api.getTool(spec.baseToolId);
    if (!base?.pointerHandler) continue;
    api.addTool(buildTool(spec, base));
  }
}
