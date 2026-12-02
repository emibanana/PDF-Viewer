import type { AnnotationCapability, AnnotationTool, HandlerFactory } from "@embedpdf/plugin-annotation";
import {
  PdfAnnotationLineEnding,
  PdfAnnotationSubtype,
  PdfStandardFont,
  PdfTextAlignment,
  PdfVerticalAlignment,
  uuidV4,
  type PdfAnnotationObject,
} from "@embedpdf/models";
import { calloutGeometry, type CloudPoint } from "@editor/services/markups/cloudModel";

type ToolRegistry = Pick<AnnotationCapability, "getTool" | "addTool">;
type Handler = HandlerFactory<PdfAnnotationObject, string>;

export const CALLOUT_TOOL_ID = "callout";
const CALLOUT_SUBJECT = "Callout";
const CALLOUT_COLOR = "#e53935";

/** The text box's leader drawn from a point: a zero-size box at the tip makes the shared geometry start the leader there. */
export function calloutFromTip(tip: CloudPoint, cursor: CloudPoint) {
  return calloutGeometry({ origin: tip, size: { width: 0, height: 0 } }, cursor);
}

/**
 * A callout in two clicks, as in Revu: the first click fixes the arrow's tip, moving pulls the
 * leader and the text box, the second click places the box and opens it for typing. Written as
 * a FreeText with `/IT /FreeTextCallout` and a `/CL` leader, which every PDF viewer draws.
 */
function calloutHandler(): Handler {
  return {
    annotationType: PdfAnnotationSubtype.FREETEXT,
    create(context) {
      let tip: CloudPoint | null = null;

      const clamp = (pos: CloudPoint): CloudPoint => ({
        x: Math.min(Math.max(pos.x, 0), context.pageSize.width),
        y: Math.min(Math.max(pos.y, 0), context.pageSize.height),
      });

      const reset = () => {
        tip = null;
        context.onPreview(null);
      };

      const layoutFor = (pos: CloudPoint) => (tip ? calloutFromTip(tip, clamp(pos)) : null);

      return {
        onClick: (pos, evt) => {
          if (evt.metaKey || evt.ctrlKey) return;
          if (!tip) {
            tip = clamp(pos);
            return;
          }
          const layout = layoutFor(pos);
          if (!layout) return;
          const tool = context.getTool();
          const defaults = (tool?.defaults ?? {}) as Record<string, unknown>;
          context.onCommit({
            fontFamily: PdfStandardFont.Helvetica,
            fontSize: 12,
            fontColor: CALLOUT_COLOR,
            strokeColor: CALLOUT_COLOR,
            strokeWidth: 1,
            color: "transparent",
            opacity: 1,
            ...defaults,
            type: PdfAnnotationSubtype.FREETEXT,
            intent: "FreeTextCallout",
            id: uuidV4(),
            pageIndex: context.pageIndex,
            created: new Date(),
            subject: CALLOUT_SUBJECT,
            contents: "",
            rect: layout.rect,
            rectangleDifferences: layout.rectangleDifferences,
            calloutLine: layout.calloutLine,
            lineEnding: PdfAnnotationLineEnding.OpenArrow,
            textAlign: PdfTextAlignment.Left,
            verticalAlign: PdfVerticalAlignment.Top,
          });
          reset();
        },
        onPointerMove: (pos) => {
          const layout = layoutFor(pos);
          if (!layout) return;
          context.onPreview({
            type: PdfAnnotationSubtype.FREETEXT,
            bounds: layout.rect,
            data: {
              rect: layout.rect,
              calloutLine: layout.calloutLine,
              textBox: layout.textBox,
              lineEnding: PdfAnnotationLineEnding.OpenArrow,
              strokeColor: CALLOUT_COLOR,
              strokeWidth: 1,
              color: "transparent",
              fontColor: CALLOUT_COLOR,
              fontSize: 12,
              fontFamily: PdfStandardFont.Helvetica,
            },
          });
        },
        onPointerLeave: () => context.onPreview(null),
        onPointerCancel: reset,
        onHandlerActiveEnd: reset,
      };
    },
  };
}

function buildTool(base: AnnotationTool): AnnotationTool {
  return {
    ...base,
    id: CALLOUT_TOOL_ID,
    name: CALLOUT_SUBJECT,
    labelKey: undefined,
    // Existing callouts stay with the text box tool and the flat-callout renderer.
    matchScore: () => 0,
    defaults: { ...(base.defaults as Record<string, unknown>), subject: CALLOUT_SUBJECT, fontColor: CALLOUT_COLOR, strokeColor: CALLOUT_COLOR },
    interaction: { ...base.interaction, cursor: "crosshair" },
    behavior: { deactivateToolAfterCreate: true, selectAfterCreate: true, editAfterCreate: true },
    clickBehavior: undefined,
    pointerHandler: calloutHandler(),
  };
}

/** Adds the Callout tool, built on the plugin's text box tool so editing, moving and undo behave the same. Safe to call again. */
export function registerCalloutTool(api: ToolRegistry): void {
  if (api.getTool(CALLOUT_TOOL_ID)) return;
  const base = api.getTool("text");
  if (!base) return;
  api.addTool(buildTool(base));
}
