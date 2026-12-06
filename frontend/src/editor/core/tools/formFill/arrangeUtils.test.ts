import { describe, expect, it } from "vitest";
import {
  arrangeBoxes,
  minimumBoxes,
  type ArrangeBox,
} from "@editor/tools/formFill/arrangeUtils";

const a: ArrangeBox = { x: 10, y: 100, width: 40, height: 20 };
const b: ArrangeBox = { x: 60, y: 50, width: 80, height: 30 };
const c: ArrangeBox = { x: 200, y: 10, width: 20, height: 10 };

describe("arrangeBoxes", () => {
  it("aligns to the outermost edge of the set", () => {
    expect(arrangeBoxes([a, b, c], "alignLeft").map((r) => r.x)).toEqual([
      10, 10, 10,
    ]);
    expect(
      arrangeBoxes([a, b, c], "alignRight").map((r) => r.x + r.width),
    ).toEqual([220, 220, 220]);
    expect(arrangeBoxes([a, b, c], "alignBottom").map((r) => r.y)).toEqual([
      10, 10, 10,
    ]);
    expect(
      arrangeBoxes([a, b, c], "alignTop").map((r) => r.y + r.height),
    ).toEqual([120, 120, 120]);
  });

  it("centres on the set's bounding box", () => {
    const centres = arrangeBoxes([a, b, c], "alignCenter").map(
      (r) => r.x + r.width / 2,
    );
    expect(centres).toEqual([115, 115, 115]);
    const middles = arrangeBoxes([a, b, c], "alignMiddle").map(
      (r) => r.y + r.height / 2,
    );
    expect(middles).toEqual([65, 65, 65]);
  });

  it("distributes equal gaps, keeping the outer two and the input order", () => {
    const out = arrangeBoxes([c, a, b], "distributeHorizontal");
    // span 10..220 = 210, widths 140, gap 35: a at 10, b at 85, c at 200.
    expect(out[1].x).toBe(10);
    expect(out[2].x).toBe(85);
    expect(out[0].x).toBe(200);
    const vertical = arrangeBoxes([a, b, c], "distributeVertical");
    expect(vertical[2].y).toBe(10);
    expect(vertical[0].y + vertical[0].height).toBe(120);
  });

  it("copies the first box's size", () => {
    expect(arrangeBoxes([b, a, c], "sameWidth").map((r) => r.width)).toEqual([
      80, 80, 80,
    ]);
    expect(arrangeBoxes([a, b, c], "sameHeight").map((r) => r.height)).toEqual([
      20, 20, 20,
    ]);
  });

  it("changes nothing with too few boxes and does not mutate its input", () => {
    expect(arrangeBoxes([a, b], "distributeHorizontal")).toEqual([a, b]);
    expect(arrangeBoxes([a], "alignLeft")).toEqual([a]);
    const copy = { ...a };
    arrangeBoxes([a, b], "alignLeft");
    expect(a).toEqual(copy);
    expect(minimumBoxes("distributeVertical")).toBe(3);
    expect(minimumBoxes("alignLeft")).toBe(2);
  });
});
