import type { PdfStampAnnoObject } from "@embedpdf/models";
import type { AnnotationCapability, AnnotationTool } from "@embedpdf/plugin-annotation";
import { turnedRect, turnPicture, turnsToUpright } from "@editor/services/markups/uprightPicture";

type StampHandler = NonNullable<AnnotationTool<PdfStampAnnoObject>["pointerHandler"]>;
type StampContext = Parameters<StampHandler["create"]>[0];

const STAMP_TOOL_IDS = ["stamp", "signatureStamp"];
const wrappers = new WeakSet<object>();

/**
 * Places the picture upright on the page as it is shown by turning the picture itself, so the
 * stamp is a plain one in the page's own space. The plugin's own way (`insertUpright`) records
 * the turn on the annotation and writes an appearance whose matrix is offset by the stamp's
 * position, which draws it misplaced and stretched in every viewer, ours included.
 */
function uprightStampHandler(inner: StampHandler): StampHandler {
  const wrapper: StampHandler = {
    annotationType: inner.annotationType,
    create: (context: StampContext) =>
      inner.create({
        ...context,
        onCommit: (annotation, created) => {
          const turns = turnsToUpright(context.pageRotation);
          const picture = created?.data instanceof ArrayBuffer ? created.data : null;
          if (turns === 0 || !picture) {
            context.onCommit(annotation, created);
            return;
          }
          void turnPicture(picture, turns).then((turned) => {
            if (!turned) {
              context.onCommit(annotation, created);
              return;
            }
            context.onCommit({ ...annotation, rect: turnedRect(annotation.rect, turns, context.pageSize) }, { data: turned.data, mimeType: turned.mimeType });
          });
        },
      }),
  };
  wrappers.add(wrapper);
  return wrapper;
}

/** Makes the stamp tools (images and signature images) place their picture upright on rotated pages. Safe to call again. */
export function registerUprightStampTools(api: Pick<AnnotationCapability, "getTool" | "addTool">): void {
  const inner = api.getTool("stamp")?.pointerHandler as StampHandler | undefined;
  if (!inner || wrappers.has(inner)) return;
  const wrapper = uprightStampHandler(inner);
  for (const id of STAMP_TOOL_IDS) {
    const tool = api.getTool(id);
    if (tool) api.addTool({ ...tool, behavior: { ...tool.behavior, insertUpright: false }, pointerHandler: wrapper });
  }
}
