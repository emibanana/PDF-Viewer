import { describe, expect, it } from "vitest";
import type { RichParagraph } from "@editor/services/markups/richText";
import { layoutRich, LINE_HEIGHT, type FontFor } from "./richTextLayout";

/** Every character is half the size wide; bold ones a fifth wider, so variants are told apart. */
const fontFor: FontFor = (bold) => ({
  key: bold ? "Bold" : "Reg",
  font: {
    widthOfTextAtSize: (text, size) => text.length * size * 0.5 * (bold ? 1.2 : 1),
    ascentAtSize: (size) => size * 0.9,
  },
});

const DEFAULTS = { size: 10, colour: "#000000" };
const text = (lines: ReturnType<typeof layoutRich>) => lines.map((line) => line.pieces.map((p) => p.text).join(""));

describe("layoutRich", () => {
  it("wraps at spaces and drops the spaces it breaks at", () => {
    const lines = layoutRich([[{ text: "aaa bbb ccc" }]], DEFAULTS, 20, fontFor);
    expect(text(lines)).toEqual(["aaa", "bbb", "ccc"]);
    expect(lines[0].width).toBe(15);
  });

  it("measures each run with its own font and size", () => {
    const paragraph: RichParagraph = [{ text: "ab", bold: true }, { text: "cd", size: 20 }];
    const [line] = layoutRich([paragraph], DEFAULTS, 1000, fontFor);
    expect(line.pieces.map((p) => [p.fontKey, p.size, p.width])).toEqual([
      ["Bold", 10, 12],
      ["Reg", 20, 20],
    ]);
    expect(line.height).toBe(20 * LINE_HEIGHT);
    expect(line.ascent).toBe(18);
  });

  it("keeps blank lines and leading spaces the user typed", () => {
    const lines = layoutRich([[{ text: "  x" }], [], [{ text: "y" }]], DEFAULTS, 100, fontFor);
    expect(text(lines)).toEqual(["  x", "", "y"]);
    expect(lines[1].height).toBe(10 * LINE_HEIGHT);
  });

  it("gives a word wider than the box its own line", () => {
    expect(text(layoutRich([[{ text: "a verylongword b" }]], DEFAULTS, 20, fontFor))).toEqual(["a", "verylongword", "b"]);
  });

  it("carries underline, strike and colour onto the pieces", () => {
    const [line] = layoutRich([[{ text: "x", underline: true, strike: true, colour: "#ff0000" }]], DEFAULTS, 100, fontFor);
    expect(line.pieces[0]).toMatchObject({ underline: true, strike: true, colour: "#ff0000" });
  });
});

describe("words that change style", () => {
  it("wrap whole instead of breaking where the style changes", () => {
    const paragraph: RichParagraph = [{ text: "aa unbelie" }, { text: "vable", bold: true }];
    expect(text(layoutRich([paragraph], DEFAULTS, 40, fontFor))).toEqual(["aa", "unbelievable"]);
  });
});
