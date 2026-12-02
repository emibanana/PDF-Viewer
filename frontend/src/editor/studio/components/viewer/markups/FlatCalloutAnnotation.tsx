import { useEffect, useRef } from "react";
import { PdfAnnotationSubtype, type PdfFreeTextAnnoObject } from "@embedpdf/models";
import type { AnnotationRendererProps, BoxedAnnotationRenderer } from "@embedpdf/plugin-annotation/react";
import { calloutShapeFor, type CalloutFont, type CalloutShape } from "@editor/services/markups/calloutShapes";
import type { Matrix, VectorItem, VectorText } from "@editor/services/pdfEdit/appearanceVectors";
import { isFlatCallout } from "@editor/components/viewer/markups/calloutTool";
import { updateMarkup } from "@editor/services/markups/markupController";

/** The clickable width around the leader line, on screen. */
const MIN_HIT_PX = 20;
const LINE_PITCH = 1.2;
/** Where the baseline sits in a line box of `LINE_PITCH` for Helvetica-like metrics, per unit of font size. */
const BASELINE = 0.945;
const GLYPH_WIDTH = 0.55;
const FALLBACK_FONT = "Helv";
const FALLBACK_FONTS: Record<string, CalloutFont> = {
  [FALLBACK_FONT]: { family: "Helvetica, Arial, sans-serif", bold: false, italic: false },
};

const round = (value: number) => Math.round(value * 1000) / 1000;
const linesOf = (text: string) => text.replace(/\r\n?/g, "\n").split("\n");

/**
 * The text of the file's appearance while `/Contents` is what it was when the file was read (the
 * appearance may wrap or style it as it likes), else `/Contents` laid out the way the appearance
 * laid out its first line: same font, size and slant, one line pitch apart (read from the first
 * two lines when there are two).
 */
function textRuns(shape: CalloutShape, contents: string): VectorText[] {
  const runs = shape.items.filter((item): item is VectorText => item.kind === "text");
  const wanted = linesOf(contents);
  if (runs.length === 0 || wanted.join("\n") === linesOf(shape.contents).join("\n")) return runs;
  const [first, second] = runs;
  const [m0, m1, m2, m3, m4, m5] = first.matrix;
  const step = second
    ? { x: second.matrix[4] - m4, y: second.matrix[5] - m5 }
    : { x: -LINE_PITCH * first.size * m2, y: -LINE_PITCH * first.size * m3 };
  return wanted.map((text, i) => ({ ...first, text, matrix: [m0, m1, m2, m3, m4 + i * step.x, m5 + i * step.y] as Matrix }));
}

interface EditorFrame {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The box the file drew, in the space of a text run (origin at its first baseline, x along the
 * text), so an editor placed there lines up with the text whichever way the page is turned. Falls
 * back to a frame sized from the text when the shape has no filled box.
 */
function editorFrame(shape: CalloutShape, run: VectorText, lineCount: number): EditorFrame {
  const [m0, m1, m2, m3, e, f] = run.matrix;
  const [a, b, c, d] = [m0, m1, -m2, -m3];
  const det = a * d - b * c;
  const box = shape.items.find((item) => item.kind === "path" && item.fill !== null);
  const numbers = box?.kind === "path" ? (box.d.match(/-?\d*\.?\d+(?:e[-+]?\d+)?/g) ?? []).map(Number) : [];
  if (Math.abs(det) > 1e-9 && numbers.length >= 4) {
    const xs: number[] = [];
    const ys: number[] = [];
    for (let i = 0; i + 1 < numbers.length; i += 2) {
      const dx = numbers[i] - e;
      const dy = numbers[i + 1] - f;
      xs.push((d * dx - c * dy) / det);
      ys.push((-b * dx + a * dy) / det);
    }
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
  }
  return { x: -2, y: -BASELINE * run.size, width: 200, height: lineCount * LINE_PITCH * run.size + run.size };
}

interface CalloutEditorProps {
  frame: EditorFrame;
  run: VectorText;
  font: CalloutFont;
  text: string;
  onCommit: (text: string) => void;
}

/** A text box laid over the callout's own, in the same direction and size as its text. */
function CalloutEditor({ frame, run, font, text, onCommit }: CalloutEditorProps) {
  const editor = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = editor.current;
    if (!node) return;
    node.focus();
    const range = document.createRange();
    range.selectNodeContents(node);
    range.collapse(false);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  }, []);
  const [m0, m1, m2, m3, m4, m5] = run.matrix;
  return (
    <foreignObject
      transform={`matrix(${round(m0)} ${round(m1)} ${round(-m2)} ${round(-m3)} ${round(m4)} ${round(m5)})`}
      x={frame.x}
      y={frame.y}
      width={frame.width}
      height={frame.height}
      style={{ pointerEvents: "auto", overflow: "visible" }}
    >
      <div
        ref={editor}
        data-testid="flat-callout-editor"
        contentEditable
        suppressContentEditableWarning
        onBlur={() => onCommit((editor.current?.innerText ?? text).replace(/\u00A0/g, " "))}
        style={{
          boxSizing: "border-box",
          width: "100%",
          minHeight: "100%",
          paddingTop: Math.max(0, -frame.y - BASELINE * run.size),
          paddingLeft: Math.max(0, -frame.x),
          background: "#ffffff",
          color: run.fill,
          outline: "none",
          cursor: "text",
          whiteSpace: "pre-wrap",
          fontFamily: font.family,
          fontWeight: font.bold ? 700 : 400,
          fontStyle: font.italic ? "italic" : "normal",
          fontSize: run.size,
          lineHeight: LINE_PITCH,
        }}
      >
        {text}
      </div>
    </foreignObject>
  );
}

/**
 * What to draw for a callout whose appearance could not be read: its leader with an arrowhead,
 * and its text in a box at the far end. The box is sized from the text, so it is an estimate.
 */
function fallbackShape(callout: PdfFreeTextAnnoObject): CalloutShape {
  const { origin } = callout.rect;
  const leader = (callout.calloutLine ?? []).map((p) => ({ x: p.x - origin.x, y: p.y - origin.y }));
  const size = callout.fontSize || 12;
  const stroke = callout.strokeColor ?? callout.color ?? "#000000";
  const fill = callout.fontColor ?? "#000000";
  const items: VectorItem[] = [];
  if (leader.length >= 2) {
    const [tip, next] = leader;
    const length = Math.hypot(next.x - tip.x, next.y - tip.y) || 1;
    const back = { x: (next.x - tip.x) / length, y: (next.y - tip.y) / length };
    const head = Math.min(6, length);
    const wing = { x: -back.y * head * 0.4, y: back.x * head * 0.4 };
    const base = { x: tip.x + back.x * head, y: tip.y + back.y * head };
    items.push({ kind: "path", d: leader.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x} ${p.y}`).join(" "), fill: null, stroke, width: 1 });
    items.push({
      kind: "path",
      d: `M ${tip.x} ${tip.y} L ${base.x + wing.x} ${base.y + wing.y} L ${base.x - wing.x} ${base.y - wing.y} Z`,
      fill: stroke,
      stroke: null,
      width: 0,
    });
  }
  const anchor = leader[leader.length - 1] ?? { x: 0, y: 0 };
  const lines = linesOf(callout.contents ?? "");
  const width = Math.max(...lines.map((line) => line.length)) * size * GLYPH_WIDTH + 6;
  const height = lines.length * size * LINE_PITCH + 4;
  items.push({
    kind: "path",
    d: `M ${anchor.x} ${anchor.y} L ${anchor.x + width} ${anchor.y} L ${anchor.x + width} ${anchor.y + height} L ${anchor.x} ${anchor.y + height} Z`,
    fill: "#ffffff",
    stroke,
    width: 1,
  });
  lines.forEach((text, i) => {
    items.push({
      kind: "text",
      text,
      size,
      font: FALLBACK_FONT,
      fill,
      matrix: [1, 0, 0, -1, anchor.x + 3, anchor.y + 2 + size + i * size * LINE_PITCH],
    });
  });
  return { items, leader, contents: callout.contents ?? "", fonts: FALLBACK_FONTS };
}

/**
 * A callout that another program drew, as sharp vectors read from its appearance stream when the
 * file was opened: the box, leader, arrowhead and text where that program put them. The plugin's
 * own callout drawing cannot place the box without `/RD` and fills the whole `/Rect`, and the
 * bitmap route blurs until it settles at every zoom. The shape lives in the annotation's own
 * space, so moving the annotation moves it.
 */
export function FlatCalloutAnnotation({ currentObject, isSelected, isEditing, scale, pageIndex, onClick }: AnnotationRendererProps) {
  const callout = currentObject as PdfFreeTextAnnoObject;
  const shape = calloutShapeFor(callout.id) ?? fallbackShape(callout);
  const { size } = callout.rect;
  const pointerEvents = !onClick ? "none" : isSelected ? "none" : "visiblePainted";
  const contents = callout.contents ?? "";
  const runs = textRuns(shape, contents);
  const leader = shape.leader.map((p, i) => `${i === 0 ? "M" : "L"}${round(p.x)} ${round(p.y)}`).join("");

  return (
    <svg
      data-testid="flat-callout"
      style={{ position: "absolute", pointerEvents: "none", zIndex: 2, overflow: "visible" }}
      width={size.width * scale}
      height={size.height * scale}
      viewBox={`0 0 ${size.width} ${size.height}`}
    >
      <g opacity={callout.opacity} onPointerDown={onClick} style={{ cursor: isSelected ? "move" : onClick ? "pointer" : "default", pointerEvents }}>
        {leader && <path d={leader} fill="none" stroke="transparent" strokeWidth={MIN_HIT_PX / scale} style={{ pointerEvents: "stroke" }} />}
        {shape.items.map((item, i) =>
          item.kind === "path" ? (
            <path key={i} d={item.d} fill={item.fill ?? "none"} stroke={item.stroke ?? "none"} strokeWidth={item.width} strokeLinejoin="miter" />
          ) : null,
        )}
        {!isEditing && runs.map((run, i) => {
          const font = shape.fonts[run.font] ?? FALLBACK_FONTS[FALLBACK_FONT];
          const [m0, m1, m2, m3, m4, m5] = run.matrix;
          return (
            <text
              key={i}
              transform={`matrix(${round(m0)} ${round(m1)} ${round(-m2)} ${round(-m3)} ${round(m4)} ${round(m5)})`}
              fontFamily={font.family}
              fontWeight={font.bold ? 700 : 400}
              fontStyle={font.italic ? "italic" : "normal"}
              fontSize={run.size}
              fill={run.fill}
              style={{ whiteSpace: "pre", userSelect: "none" }}
            >
              {run.text}
            </text>
          );
        })}
      </g>
      {isEditing && runs[0] && (
        <CalloutEditor
          frame={editorFrame(shape, runs[0], linesOf(contents).length)}
          run={runs[0]}
          font={shape.fonts[runs[0].font] ?? FALLBACK_FONTS[FALLBACK_FONT]}
          text={contents}
          onCommit={(text) => {
            if (text !== contents) updateMarkup(pageIndex, callout.id, { contents: text });
          }}
        />
      )}
    </svg>
  );
}

/**
 * Takes over the flat callouts of other programs. Our own callouts carry `/RD`, so the plugin's
 * renderer places their box; this one moves like the plugin's, edits its text in place, and has no
 * handles.
 */
export const FLAT_CALLOUT_RENDERER: BoxedAnnotationRenderer = {
  id: "flat-callout",
  matches: (annotation) => annotation.type === PdfAnnotationSubtype.FREETEXT && isFlatCallout(annotation),
  render: (props) => <FlatCalloutAnnotation {...props} />,
  interactionDefaults: { isDraggable: true, isResizable: false, isRotatable: false },
  isDraggable: (draggable, { isEditing }) => draggable && !isEditing,
  onDoubleClick: (id, setEditingId) => setEditingId(id),
  useAppearanceStream: false,
};
