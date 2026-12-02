import { describe, expect, it } from "vitest";
import { prepareForPaste, translateGeometry } from "./markupClipboard";

describe("translateGeometry", () => {
  it("moves rectangles, points and nested point lists, and leaves sizes alone", () => {
    const moved = translateGeometry(
      {
        rect: { origin: { x: 10, y: 20 }, size: { width: 30, height: 40 } },
        vertices: [
          { x: 1, y: 2 },
          { x: 3, y: 4 },
        ],
        linePoints: { start: { x: 0, y: 0 }, end: { x: 5, y: 5 } },
        strokeWidth: 2,
        custom: { markup: { v: 1, controlPoints: [{ x: 7, y: 8 }] } },
      },
      100,
      -10,
    );
    expect(moved.rect).toEqual({ origin: { x: 110, y: 10 }, size: { width: 30, height: 40 } });
    expect(moved.vertices[1]).toEqual({ x: 103, y: -6 });
    expect(moved.linePoints.end).toEqual({ x: 105, y: -5 });
    expect(moved.strokeWidth).toBe(2);
    expect(moved.custom.markup.controlPoints[0]).toEqual({ x: 107, y: -2 });
  });

  it("keeps dates as they are", () => {
    const created = new Date(0);
    expect(translateGeometry({ created }, 1, 1).created).toBe(created);
  });
});

describe("prepareForPaste", () => {
  const cloud = { id: "cloud", type: 5, rect: { origin: { x: 0, y: 0 }, size: { width: 10, height: 10 } }, pageIndex: 0 };
  const box = { id: "box", type: 3, inReplyToId: "cloud", replyType: "Group", pageIndex: 0, rect: cloud.rect };

  it("gives every copy a new id and page and relinks a group to the new parent", () => {
    const [newCloud, newBox] = prepareForPaste([cloud, box], 4, 14, 14);
    expect(newCloud.id).not.toBe("cloud");
    expect(newCloud.pageIndex).toBe(4);
    expect(newBox.inReplyToId).toBe(newCloud.id);
    expect(newBox.replyType).toBe("Group");
    expect((newCloud.rect as typeof cloud.rect).origin).toEqual({ x: 14, y: 14 });
  });

  it("drops a link whose parent was not copied", () => {
    const [onlyBox] = prepareForPaste([box], 1, 0, 0);
    expect(onlyBox.inReplyToId).toBeUndefined();
    expect(onlyBox.replyType).toBeUndefined();
  });
});
