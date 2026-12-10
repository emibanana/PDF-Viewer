import type { CSSProperties, PointerEvent } from "react";
import "@editor/components/viewer/selectionHandleUI.css";

const HANDLE_SIZE = 7;
const OUTLINE_BLUE = "#4aa3e8";
const FILL_BLUE = "#2d7fc6";
const FILL_VERTEX = "#c9a52a";
const EDGE = "#2b2b2b";

type HandleRenderProps = { style: CSSProperties } & Record<string, unknown>;
type PointerHandler = (e: PointerEvent<HTMLDivElement>) => void;

const DRAGGING_CLASS = "markup-node-dragging";
const DRAG_END_EVENTS = ["pointerup", "pointercancel", "blur"] as const;

/** Marks the node and the page as dragging until the pointer is released, for the CSS ring and crosshair. */
function markNodeDrag(e: PointerEvent<HTMLDivElement>) {
  if (e.button !== 0) return;
  const node = e.currentTarget;
  node.setAttribute("data-dragging", "");
  document.documentElement.classList.add(DRAGGING_CLASS);
  const end = () => {
    node.removeAttribute("data-dragging");
    document.documentElement.classList.remove(DRAGGING_CLASS);
    for (const type of DRAG_END_EVENTS) window.removeEventListener(type, end, true);
  };
  for (const type of DRAG_END_EVENTS) window.addEventListener(type, end, true);
}

function sharp(
  {
    backgroundColor: _bg,
    style,
    onPointerDown,
    ...rest
  }: HandleRenderProps & { backgroundColor?: string },
  fill: string,
  round: boolean,
) {
  return (
    <div
      {...rest}
      className="markup-node"
      onPointerDown={(e) => {
        (onPointerDown as PointerHandler | undefined)?.(e);
        markNodeDrag(e);
      }}
      style={{
        ...style,
        width: HANDLE_SIZE,
        height: HANDLE_SIZE,
        background: fill,
        border: `1px solid ${EDGE}`,
        borderRadius: round ? "50%" : 0,
        boxSizing: "border-box",
      }}
    />
  );
}

/** Small, crisp handles and a thin dashed outline, the way Bluebeam draws a selected markup; selectionHandleUI.css adds the halo and node hover/drag feedback. */
export const selectionHandleUI = {
  selectionOutline: {
    color: OUTLINE_BLUE,
    style: "dashed",
    width: 1,
    offset: 3,
  },
  resizeUI: {
    size: HANDLE_SIZE,
    color: FILL_BLUE,
    component: (p: HandleRenderProps) => sharp(p, FILL_BLUE, false),
  },
  vertexUI: {
    size: HANDLE_SIZE,
    color: FILL_VERTEX,
    component: (p: HandleRenderProps) => sharp(p, FILL_VERTEX, true),
  },
  rotationUI: {
    size: HANDLE_SIZE,
    margin: 18,
    color: FILL_BLUE,
    connectorColor: OUTLINE_BLUE,
    iconColor: "transparent",
    border: { color: EDGE, style: "solid", width: 1 },
  },
} as const;
