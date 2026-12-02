import { describe, expect, it } from "vitest";
import { turnedRect, turnsToUpright } from "./uprightPicture";

const page = { width: 600, height: 800 };
const rect = (x: number, y: number, width: number, height: number) => ({ origin: { x, y }, size: { width, height } });

describe("turnsToUpright", () => {
  it("turns a picture back by as much as the page is turned", () => {
    expect([0, 1, 2, 3].map(turnsToUpright)).toEqual([0, 3, 2, 1]);
  });

  it("reads turns beyond a full circle and negative ones the same way", () => {
    expect(turnsToUpright(5)).toBe(3);
    expect(turnsToUpright(-1)).toBe(1);
  });
});

describe("turnedRect", () => {
  it("keeps the rectangle for even turns", () => {
    expect(turnedRect(rect(100, 100, 200, 50), 0, page)).toEqual(rect(100, 100, 200, 50));
    expect(turnedRect(rect(100, 100, 200, 50), 2, page)).toEqual(rect(100, 100, 200, 50));
  });

  it("swaps width and height about the centre for odd turns", () => {
    expect(turnedRect(rect(100, 100, 200, 50), 1, page)).toEqual(rect(175, 25, 50, 200));
    expect(turnedRect(rect(100, 100, 200, 50), 3, page)).toEqual(rect(175, 25, 50, 200));
  });

  it("moves a turned rectangle back onto the page", () => {
    expect(turnedRect(rect(0, 0, 200, 50), 1, page).origin).toEqual({ x: 75, y: 0 });
    expect(turnedRect(rect(500, 760, 100, 40), 1, page).origin).toEqual({ x: 530, y: 700 });
  });

  it("aligns a side to the page's top or left when the page is shorter than the rectangle there", () => {
    expect(turnedRect(rect(10, 10, 300, 100), 1, { width: 120, height: 150 })).toEqual(rect(20, 0, 100, 300));
  });
});
