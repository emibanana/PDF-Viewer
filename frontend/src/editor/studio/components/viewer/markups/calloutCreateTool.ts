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
import { patching } from "@embedpdf/plugin-annotation";
import { calloutGeometry, type CloudPoint } from "@editor/services/markups/cloudModel";
import { pageTurnsOf } from "@editor/services/markups/pageTurns";
import { isCallout } from "@editor/services/markups/textBoxModel";

type ToolRegistry = Pick<AnnotationCapability, "getTool" | "addTool">;
type Handler = HandlerFactory<PdfAnnotationObject, string>;

export const CALLOUT_TOOL_ID = "callout";
const CALLOUT_SUBJECT = "Callout";
const CALLOUT_COLOR = "#e53935";

/** The text box's leader drawn from a point: a zero-size box at the tip makes the shared geometry start the leader there. */
export function calloutFromTip(tip: CloudPoint, cursor: CloudPoint, turns = 0) {
  return calloutGeometry({ origin: tip, size: { width: 0, height: 0 } }, cursor, turns);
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

      const turns = pageTurnsOf(context.pageIndex);
      const layoutFor = (pos: CloudPoint) => (tip ? calloutFromTip(tip, clamp(pos), turns) : null);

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
            custom: {
              textBox: {
                turn: turns * 90,
                colour: defaults.fontColor ?? CALLOUT_COLOR,
                size: defaults.fontSize ?? 12,
                margin: 1,
              },
            },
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
    matchScore: (annotation) => (isCallout(annotation) ? 10 : 0),
    // Moves and leader edits keep the box, leader and `/RD` together.
    transform: patching.patchCalloutFreeText as AnnotationTool["transform"],
    defaults: {
      ...(base.defaults as Record<string, unknown>),
      subject: CALLOUT_SUBJECT,
      fontColor: CALLOUT_COLOR,
      strokeColor: CALLOUT_COLOR,
    },
    interaction: { ...base.interaction, cursor: "crosshair" },
    behavior: { deactivateToolAfterCreate: true, selectAfterCreate: true, editAfterCreate: false },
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
