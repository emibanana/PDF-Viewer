import { useEffect, useRef, type CSSProperties } from "react";
import {
  PdfAnnotationLineEnding,
  PdfAnnotationSubtype,
  PdfVerticalAlignment,
  standardFontCssProperties,
  textAlignmentToCss,
  type PdfFreeTextAnnoObject,
  type Position,
  type Rect,
} from "@embedpdf/models";
import { patching } from "@embedpdf/plugin-annotation";
import type { AnnotationRendererProps, BoxedAnnotationRenderer } from "@embedpdf/plugin-annotation/react";
import { arrowHead } from "@editor/services/markups/arrowHead";
import { markupExtrasFor } from "@editor/services/markups/fileMarkupExtras";
import { updateMarkup } from "@editor/services/markups/markupController";
import type { RichParagraph } from "@editor/services/markups/richText";
import { displayRuns, isCallout, normaliseBreaks, textMarginOf, textTurnOf } from "@editor/services/markups/textBoxModel";
import { endTextEdit, startTextEdit, useIsTextEditing } from "@editor/services/markups/textEditStore";

/** The clickable width around the leader line, on screen. */
const MIN_HIT_PX = 20;
const DEFAULT_SIZE = 12;

const VERTICAL_ALIGN = {
  [PdfVerticalAlignment.Top]: "flex-start",
  [PdfVerticalAlignment.Middle]: "center",
  [PdfVerticalAlignment.Bottom]: "flex-end",
} as const;

function RichLines({ paragraphs, scale }: { paragraphs: RichParagraph[]; scale: number }) {
  return paragraphs.map((paragraph, i) => (
    <div key={i}>
      {paragraph.length === 0 ? (
        <br />
      ) : (
        paragraph.map((run, j) => (
          <span
            key={j}
            style={{
              fontWeight: run.bold ? 700 : undefined,
              fontStyle: run.italic ? "italic" : undefined,
              textDecoration:
                [run.underline && "underline", run.strike && "line-through"].filter(Boolean).join(" ") || undefined,
              fontSize: run.size === undefined ? undefined : run.size * scale,
              color: run.colour,
            }}
          >
            {run.text}
          </span>
        ))
      )}
    </div>
  ));
}

function placeCaret(node: HTMLElement): void {
  node.focus({ preventScroll: true });
  const range = document.createRange();
  range.selectNodeContents(node);
  range.collapse(false);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

interface EditorProps {
  text: string;
  style: CSSProperties;
  onCommit: (text: string) => void;
  onDone: () => void;
}

/**
 * The box's text while it is typed in. Ends on Escape or a press anywhere outside it, and commits
 * what was typed however it goes away, including its page leaving the screen.
 */
function TextEditor({ text, style, onCommit, onDone }: EditorProps) {
  const ref = useRef<HTMLDivElement>(null);
  const latest = useRef({ onCommit, onDone });
  latest.current = { onCommit, onDone };
  const initial = useRef(text);

  useEffect(() => {
    const node = ref.current;
    if (!node) return undefined;
    node.textContent = initial.current;
    placeCaret(node);
    // The plugin stacks a selected annotation's drag layer over its content, which would take the presses meant for the text.
    const layer = node.closest<HTMLElement>("[data-no-interaction] > div");
    const stacking = layer?.style.zIndex ?? "";
    if (layer) layer.style.zIndex = String(Number(stacking) + 1);
    let typed = false;
    const onInput = () => {
      typed = true;
    };
    const onPointerDown = (event: PointerEvent) => {
      if (!node.contains(event.target as Node)) latest.current.onDone();
    };
    node.addEventListener("input", onInput);
    window.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      node.removeEventListener("input", onInput);
      if (layer) layer.style.zIndex = stacking;
      // Still connected means React is only re-running the effect, not removing the box.
      if (!node.isConnected) latest.current.onDone();
      if (!typed) return;
      // `innerText` is layout-dependent and missing outside a browser; a detached node only has its text.
      const value = (node.isConnected ? node.innerText : undefined) ?? node.textContent ?? "";
      latest.current.onCommit(value.replace(/ /g, " ").replace(/\n$/, ""));
    };
  }, []);

  return (
    <div
      ref={ref}
      data-testid="text-box-editor"
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      role="textbox"
      aria-multiline="true"
      onPointerDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        latest.current.onDone();
      }}
      // Focus lost to another window comes back; focus lost to another control ends the edit.
      onBlur={() => {
        if (document.activeElement !== ref.current) latest.current.onDone();
      }}
      style={{
        ...style,
        pointerEvents: "auto",
        cursor: "text",
        userSelect: "text",
      }}
    />
  );
}

/** The leader of a callout with its arrowhead, in points from the annotation's left and top. */
function Leader({
  box,
  points,
  scale,
  onClick,
  isSelected,
}: {
  box: PdfFreeTextAnnoObject;
  points: Position[];
  scale: number;
  onClick: AnnotationRendererProps["onClick"];
  isSelected: boolean;
}) {
  const [tip, next] = points;
  const width = box.strokeWidth || 1;
  const stroke = box.strokeColor ?? box.fontColor;
  const arrow = box.lineEnding === PdfAnnotationLineEnding.OpenArrow || box.lineEnding === PdfAnnotationLineEnding.ClosedArrow;
  const head = arrow ? arrowHead(tip, next, width) : null;
  const ending = head
    ? null
    : patching.createEnding(box.lineEnding, width, Math.atan2(tip.y - next.y, tip.x - next.x), tip.x, tip.y);
  const line = points.map((p) => `${p.x},${p.y}`).join(" ");
  return (
    <>
      <polyline
        points={line}
        fill="none"
        stroke="transparent"
        strokeWidth={Math.max(width, MIN_HIT_PX / scale)}
        onPointerDown={onClick}
        style={{
          cursor: "pointer",
          pointerEvents: !onClick || isSelected ? "none" : "stroke",
        }}
      />
      <polyline points={line} fill="none" stroke={stroke} strokeWidth={width} opacity={box.opacity} />
      {head && (
        <path
          data-testid="callout-arrow"
          d={`M ${head.map((p) => `${p.x} ${p.y}`).join(" L ")}${box.lineEnding === PdfAnnotationLineEnding.ClosedArrow ? " Z" : ""}`}
          stroke={stroke}
          fill={box.lineEnding === PdfAnnotationLineEnding.ClosedArrow ? stroke : "none"}
          strokeWidth={width}
          opacity={box.opacity}
        />
      )}
      {ending && (
        <path
          d={ending.d}
          transform={ending.transform}
          stroke={stroke}
          fill={ending.filled ? stroke : "none"}
          strokeWidth={width}
          opacity={box.opacity}
        />
      )}
    </>
  );
}

/**
 * Every text box and callout, ours or another program's: its box, leader and text, typed in place.
 * Sizes follow what Revu draws: the text sits inside the border and margin, turns with `/Rotate`,
 * and keeps its line breaks and styled runs.
 */
export function TextBoxAnnotation({
  currentObject,
  isSelected,
  scale,
  pageIndex,
  onClick,
}: AnnotationRendererProps) {
  const box = currentObject as PdfFreeTextAnnoObject;
  const extras = markupExtrasFor(box.id)?.text;
  const editing = useIsTextEditing(box.id);

  const callout = isCallout(box);
  const rect: Rect = box.rect;
  const inner = callout ? patching.computeTextBoxFromRD(rect, box.rectangleDifferences) : rect;
  const x = inner.origin.x - rect.origin.x;
  const y = inner.origin.y - rect.origin.y;
  const { width, height } = inner.size;
  const strokeWidth = box.strokeWidth ?? 0;
  const stroke = box.strokeColor ?? box.fontColor;
  const fill = box.color ?? box.backgroundColor ?? "transparent";
  const turn = textTurnOf(box);
  const sideways = Math.abs(turn % 180) === 90;
  const frameWidth = sideways ? height : width;
  const frameHeight = sideways ? width : height;
  const contents = normaliseBreaks(box.contents ?? "");
  const runs = displayRuns(box);
  const size = box.fontSize || DEFAULT_SIZE;
  const pointerEvents = !onClick ? "none" : isSelected && !editing ? "none" : "auto";

  const textStyle: CSSProperties = {
    boxSizing: "border-box",
    // Half a point of slack: screen fonts are a hair wider than the metrics boxes are sized with.
    width: `calc(100% + ${scale}px)`,
    marginLeft: -0.5 * scale,
    minHeight: editing ? "100%" : undefined,
    padding: (strokeWidth + textMarginOf(box)) * scale,
    outline: "none",
    whiteSpace: "pre-wrap",
    overflowWrap: "break-word",
    color: box.fontColor,
    fontSize: size * scale,
    ...standardFontCssProperties(box.fontFamily),
    lineHeight: extras?.lineHeight ?? 1.15,
    textAlign: textAlignmentToCss(box.textAlign),
    opacity: box.opacity,
  };

  return (
    <div
      data-testid={callout ? "callout-box" : "text-box"}
      style={{
        position: "absolute",
        width: rect.size.width * scale,
        height: rect.size.height * scale,
        zIndex: 2,
        pointerEvents: "none",
        cursor: isSelected && !editing ? "move" : "default",
      }}
    >
      <svg
        width={rect.size.width * scale}
        height={rect.size.height * scale}
        viewBox={`0 0 ${rect.size.width} ${rect.size.height}`}
        style={{
          position: "absolute",
          overflow: "visible",
          pointerEvents: "none",
        }}
      >
        {callout && (
          <Leader
            box={box}
            points={(box.calloutLine ?? []).map((p) => ({
              x: p.x - rect.origin.x,
              y: p.y - rect.origin.y,
            }))}
            scale={scale}
            onClick={onClick}
            isSelected={isSelected}
          />
        )}
        <rect
          x={x + strokeWidth / 2}
          y={y + strokeWidth / 2}
          width={Math.max(0, width - strokeWidth)}
          height={Math.max(0, height - strokeWidth)}
          fill={fill}
          stroke={strokeWidth > 0 ? stroke : "none"}
          strokeWidth={strokeWidth}
          opacity={box.opacity}
        />
      </svg>
      <div
        onPointerDown={onClick}
        style={{
          position: "absolute",
          left: x * scale,
          top: y * scale,
          width: width * scale,
          height: height * scale,
          pointerEvents,
          cursor: isSelected && !editing ? "move" : onClick ? "pointer" : "default",
        }}
      >
        <div
          style={{
            position: "absolute",
            left: ((width - frameWidth) / 2) * scale,
            top: ((height - frameHeight) / 2) * scale,
            width: frameWidth * scale,
            height: frameHeight * scale,
            transform: turn ? `rotate(${-turn}deg)` : undefined,
            display: "flex",
            flexDirection: "column",
            justifyContent: VERTICAL_ALIGN[box.verticalAlign] ?? "flex-start",
            // Descenders of a box sized to its text reach a little past it.
            overflow: editing ? "visible" : "clip",
            overflowClipMargin: 4 * scale,
          }}
        >
          {editing ? (
            <TextEditor
              text={contents}
              style={textStyle}
              onCommit={(text) => {
                if (text !== contents) updateMarkup(pageIndex, box.id, { contents: text });
              }}
              onDone={() => endTextEdit(box.id)}
            />
          ) : (
            <div style={{ ...textStyle, userSelect: "none" }}>
              {runs ? <RichLines paragraphs={runs} scale={scale} /> : contents}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * The callout's handles: arrow tip, knee, then the four corners of its text box. The plugin's own
 * handles offer two of the corners.
 */
export const calloutVertices = {
  extractVertices: (annotation: PdfFreeTextAnnoObject): Position[] => {
    const [tip, knee, topLeft, bottomRight] = patching.calloutVertexConfig.extractVertices(annotation);
    return [tip, knee, topLeft, { x: bottomRight.x, y: topLeft.y }, bottomRight, { x: topLeft.x, y: bottomRight.y }];
  },
  transformAnnotation: (annotation: PdfFreeTextAnnoObject, vertices: Position[]) => {
    const before = calloutVertices.extractVertices(annotation);
    const [tip, knee, ...corners] = vertices;
    const moved = corners.findIndex((point, i) => point.x !== before[i + 2].x || point.y !== before[i + 2].y);
    let [left, top] = [before[2].x, before[2].y];
    let [right, bottom] = [before[4].x, before[4].y];
    if (moved >= 0) {
      const point = corners[moved];
      // Corners run clockwise from the top left.
      if (moved === 0 || moved === 3) left = point.x;
      else right = point.x;
      if (moved <= 1) top = point.y;
      else bottom = point.y;
    }
    return patching.calloutVertexConfig.transformAnnotation(annotation, [
      tip,
      knee,
      { x: Math.min(left, right), y: Math.min(top, bottom) },
      { x: Math.max(left, right), y: Math.max(top, bottom) },
    ]);
  },
};

const shared = {
  render: (props: AnnotationRendererProps) => <TextBoxAnnotation {...props} />,
  // The plugin's own editing state is never set: it outlives the edit and blocks dragging and double-clicks.
  onDoubleClick: (id: string) => startTextEdit(id),
  useAppearanceStream: false,
};

export const CALLOUT_RENDERER: BoxedAnnotationRenderer = {
  ...shared,
  id: "studio-callout",
  matches: isCallout,
  // A callout's arrow usually ends on another markup, which must not cover the arrow's handle.
  zIndex: 2,
  // `matches` only admits callouts, which the plugin's renderer type cannot say.
  vertexConfig: calloutVertices as unknown as BoxedAnnotationRenderer["vertexConfig"],
  interactionDefaults: {
    isDraggable: true,
    isResizable: false,
    isRotatable: false,
  },
};

export const TEXT_BOX_RENDERER: BoxedAnnotationRenderer = {
  ...shared,
  id: "studio-text-box",
  matches: (annotation) => annotation.type === PdfAnnotationSubtype.FREETEXT && !isCallout(annotation),
  interactionDefaults: {
    isDraggable: true,
    isResizable: true,
    isRotatable: true,
  },
};
