import { useEffect, useRef } from "react";
import { PdfAnnotationSubtype, PdfVerticalAlignment, standardFontCssProperties, textAlignmentToCss, type PdfFreeTextAnnoObject } from "@embedpdf/models";
import type { AnnotationRendererProps, BoxedAnnotationRenderer } from "@embedpdf/plugin-annotation/react";
import { isFileColourUnpainted } from "@editor/services/markups/unfilledTextBoxes";
import { updateMarkup } from "@editor/services/markups/markupController";

const VERTICAL_ALIGN = {
  [PdfVerticalAlignment.Top]: "flex-start",
  [PdfVerticalAlignment.Middle]: "center",
  [PdfVerticalAlignment.Bottom]: "flex-end",
} as const;

/** A text box another program typed onto the page, drawn like the plugin's but with no background. */
export function UnfilledTextAnnotation({ currentObject, isSelected, isEditing, scale, pageIndex, onClick }: AnnotationRendererProps) {
  const box = currentObject as PdfFreeTextAnnoObject;
  const editor = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const node = editor.current;
    if (!isEditing || !node) return;
    node.focus();
    const range = document.createRange();
    range.selectNodeContents(node);
    range.collapse(false);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  }, [isEditing]);

  const contents = box.contents ?? "";
  return (
    <div
      data-testid="unfilled-text-box"
      style={{
        position: "absolute",
        width: box.rect.size.width * scale,
        height: box.rect.size.height * scale,
        zIndex: 2,
        cursor: isSelected && !isEditing ? "move" : "default",
        pointerEvents: !onClick ? "none" : isSelected && !isEditing ? "none" : "auto",
      }}
      onPointerDown={onClick}
    >
      <span
        ref={editor}
        tabIndex={0}
        contentEditable={isEditing}
        suppressContentEditableWarning
        onBlur={() => {
          if (!isEditing) return;
          const text = (editor.current?.innerText ?? contents).replace(/\u00A0/g, " ");
          if (text !== contents) updateMarkup(pageIndex, box.id, { contents: text });
        }}
        style={{
          display: "flex",
          flexDirection: "column",
          justifyContent: VERTICAL_ALIGN[box.verticalAlign] ?? "flex-start",
          width: "100%",
          height: "100%",
          overflow: "hidden",
          outline: "none",
          lineHeight: 1.18,
          color: box.fontColor,
          fontSize: box.fontSize * scale,
          ...standardFontCssProperties(box.fontFamily),
          textAlign: textAlignmentToCss(box.textAlign),
                    opacity: box.opacity,
          cursor: isEditing ? "text" : onClick ? "pointer" : "default",
        }}
      >
        {contents}
      </span>
    </div>
  );
}

/**
 * Takes over a text box while its colour is still the one the file gave it and the file does not
 * paint it; once the user picks a fill, the plugin's own drawing applies again.
 */
export const UNFILLED_TEXT_RENDERER: BoxedAnnotationRenderer = {
  id: "unfilled-text",
  matches: (annotation) =>
    annotation.type === PdfAnnotationSubtype.FREETEXT &&
    !annotation.calloutLine?.length &&
    isFileColourUnpainted(annotation.id, annotation.color ?? annotation.backgroundColor),
  render: (props) => <UnfilledTextAnnotation {...props} />,
  interactionDefaults: { isDraggable: true, isResizable: true, isRotatable: true },
  isDraggable: (draggable, { isEditing }) => draggable && !isEditing,
  onDoubleClick: (id, setEditingId) => setEditingId(id),
  useAppearanceStream: false,
};
