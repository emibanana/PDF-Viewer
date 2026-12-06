/**
 * Align, distribute and match-size for a set of fields on one page. Boxes are CropBox-relative,
 * lower-left-origin points (y grows upward), the space add/modify edits use.
 */
export interface ArrangeBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type ArrangeOp =
  | "alignLeft"
  | "alignCenter"
  | "alignRight"
  | "alignTop"
  | "alignMiddle"
  | "alignBottom"
  | "distributeHorizontal"
  | "distributeVertical"
  | "sameWidth"
  | "sameHeight";

/** Distributing needs a middle box to move; every other operation needs two boxes. */
export function minimumBoxes(op: ArrangeOp): number {
  return op === "distributeHorizontal" || op === "distributeVertical" ? 3 : 2;
}

function distribute(
  boxes: ArrangeBox[],
  start: "x" | "y",
  size: "width" | "height",
): ArrangeBox[] {
  const order = boxes
    .map((box, index) => ({ box, index }))
    .sort((a, b) => a.box[start] - b.box[start]);
  const first = order[0].box;
  const last = order[order.length - 1].box;
  const span = last[start] + last[size] - first[start];
  const used = order.reduce((sum, { box }) => sum + box[size], 0);
  const gap = (span - used) / (order.length - 1);
  const result = boxes.map((box) => ({ ...box }));
  let cursor = first[start];
  for (const { box, index } of order) {
    result[index][start] = cursor;
    cursor += box[size] + gap;
  }
  return result;
}

/**
 * The boxes after the operation, in the order given. Fewer boxes than the operation needs
 * come back unchanged. Same-size operations copy the first box, the one the user marked first.
 */
export function arrangeBoxes(boxes: ArrangeBox[], op: ArrangeOp): ArrangeBox[] {
  if (boxes.length < minimumBoxes(op)) return boxes.map((b) => ({ ...b }));
  const left = Math.min(...boxes.map((b) => b.x));
  const right = Math.max(...boxes.map((b) => b.x + b.width));
  const bottom = Math.min(...boxes.map((b) => b.y));
  const top = Math.max(...boxes.map((b) => b.y + b.height));

  switch (op) {
    case "alignLeft":
      return boxes.map((b) => ({ ...b, x: left }));
    case "alignRight":
      return boxes.map((b) => ({ ...b, x: right - b.width }));
    case "alignCenter":
      return boxes.map((b) => ({ ...b, x: (left + right) / 2 - b.width / 2 }));
    case "alignBottom":
      return boxes.map((b) => ({ ...b, y: bottom }));
    case "alignTop":
      return boxes.map((b) => ({ ...b, y: top - b.height }));
    case "alignMiddle":
      return boxes.map((b) => ({
        ...b,
        y: (bottom + top) / 2 - b.height / 2,
      }));
    case "distributeHorizontal":
      return distribute(boxes, "x", "width");
    case "distributeVertical":
      return distribute(boxes, "y", "height");
    case "sameWidth":
      return boxes.map((b) => ({ ...b, width: boxes[0].width }));
    case "sameHeight":
      return boxes.map((b) => ({ ...b, height: boxes[0].height }));
  }
}
