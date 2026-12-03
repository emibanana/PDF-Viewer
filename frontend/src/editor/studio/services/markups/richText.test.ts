import { describe, expect, it } from "vitest";
import {
  currentRichText,
  isStyled,
  mergeRichText,
  normaliseColour,
  parseRichHtml,
  plainOf,
  readRichText,
  richToXhtml,
  sameRichText,
  type RichBase,
  type RichParagraph,
} from "./richText";

const BASE: RichBase = { size: 12, colour: "#000000", family: "Helvetica" };

describe("parseRichHtml", () => {
  it("reads an Acrobat /RC body into styled runs", () => {
    const rc =
      '<?xml version="1.0"?><body xmlns="http://www.w3.org/1999/xhtml" xmlns:xfa="http://www.xfa.org/schema/xfa-data/1.0/" xfa:spec="2.0.2" style="font-size:12pt;font-family:Helvetica;color:#000000">' +
      '<p dir="ltr"><span style="font-weight:bold;color:#ff0000">Red &amp; bold</span><span> plain</span></p>' +
      '<p dir="ltr"><span style="font-style:italic;text-decoration:underline line-through;font-size:18pt">big</span></p></body>';
    expect(parseRichHtml(rc, BASE)).toEqual([
      [{ text: "Red & bold", bold: true, colour: "#ff0000" }, { text: " plain" }],
      [{ text: "big", italic: true, underline: true, strike: true, size: 18 }],
    ]);
  });

  it("reads the HTML a contenteditable produces", () => {
    const html = "plain <b>bold</b> <i><u>both</u></i><div>second<br>third</div><div><br></div>";
    expect(parseRichHtml(html, BASE)).toEqual([
      [{ text: "plain " }, { text: "bold", bold: true }, { text: " " }, { text: "both", italic: true, underline: true }],
      [{ text: "second" }],
      [{ text: "third" }],
    ]);
  });

  it("reads font colour, strike and px sizes, and drops styles that repeat the default", () => {
    const html = '<font color="#00f">blue</font><s>gone</s><span style="font-size:16px;color:rgb(0, 0, 0)">px</span>';
    expect(parseRichHtml(html, BASE)).toEqual([
      [{ text: "blue", colour: "#0000ff" }, { text: "gone", strike: true }, { text: "px" }],
    ]);
  });

  it("decodes entities, ignores scripts and never throws on junk", () => {
    expect(plainOf(parseRichHtml("a &lt; b &#65;&#x42;<script>alert(1)</script>", BASE))).toBe("a < b AB");
    expect(() => parseRichHtml("<<<>>> <b <i", BASE)).not.toThrow();
    expect(parseRichHtml("", BASE)).toEqual([[]]);
  });
});

describe("richToXhtml", () => {
  const paragraphs: RichParagraph[] = [
    [{ text: "A < B", bold: true, colour: "#ff0000" }, { text: " end" }],
    [{ text: "x", italic: true, underline: true, size: 20 }],
  ];

  it("writes spans whose styles read back to the same runs", () => {
    const xhtml = richToXhtml(paragraphs, BASE);
    expect(xhtml).toContain('style="font-size:12pt;font-family:Helvetica;color:#000000"');
    expect(xhtml).toContain("A &lt; B");
    expect(parseRichHtml(xhtml, BASE)).toEqual(paragraphs);
  });
});

describe("rich text in custom", () => {
  const paragraphs: RichParagraph[] = [[{ text: "hi", bold: true }]];

  it("stores styled text beside other keys and reads it back", () => {
    const custom = mergeRichText({ markup: { v: 1 } }, paragraphs);
    expect(custom.markup).toEqual({ v: 1 });
    expect(readRichText(custom)).toEqual(paragraphs);
  });

  it("removes the key for plain text or null", () => {
    expect(readRichText(mergeRichText({}, [[{ text: "plain" }]]))).toBeNull();
    expect(readRichText(mergeRichText(mergeRichText({}, paragraphs), null))).toBeNull();
  });

  it("ignores malformed stored values", () => {
    expect(readRichText({ richText: { paragraphs: "no" } })).toBeNull();
    expect(readRichText({ richText: { paragraphs: [[{ text: 5 }, { text: "ok", size: -3, colour: "red" }]] } })).toEqual([[{ text: "ok" }]]);
    expect(readRichText(undefined)).toBeNull();
  });
});

describe("helpers", () => {
  it("normalises colours", () => {
    expect(normaliseColour("#F00")).toBe("#ff0000");
    expect(normaliseColour("rgb(1, 2, 3)")).toBe("#010203");
    expect(normaliseColour("red")).toBeUndefined();
  });

  it("knows whether text is styled", () => {
    expect(isStyled([[{ text: "a" }]])).toBe(false);
    expect(isStyled([[{ text: "a", size: 9 }]])).toBe(true);
  });
});

describe("text that is edited elsewhere", () => {
  const rich: RichParagraph[] = [[{ text: "Hello ", bold: true }, { text: "world" }]];

  it("uses the runs only while they still match the plain text", () => {
    const custom = mergeRichText({}, rich);
    expect(currentRichText(custom, "Hello world")).toEqual(rich);
    expect(currentRichText(custom, "Replaced")).toBeNull();
  });

  it("overwrites removed runs instead of deleting the key, because the engine ignores an empty custom", () => {
    const cleared = mergeRichText(mergeRichText({}, rich), null);
    expect(cleared).toEqual({ richText: { v: 1, paragraphs: [] } });
    expect(currentRichText(cleared, "Hello world")).toBeNull();
  });

  it("compares paragraphs by what they store, not by key order", () => {
    expect(sameRichText([[{ text: "a", italic: true, bold: true }]], [[{ text: "a", bold: true, italic: true }]])).toBe(true);
    expect(sameRichText([[{ text: "a" }]], [[{ text: "b" }]])).toBe(false);
  });
});

describe("hostile input", () => {
  it("scans an unterminated tag followed by many spaces in linear time", () => {
    const started = performance.now();
    parseRichHtml(`<a${" ".repeat(20_000)}x`);
    expect(performance.now() - started).toBeLessThan(500);
  });

  it("scans many unclosed style blocks in linear time", () => {
    const started = performance.now();
    parseRichHtml("<style>".repeat(50_000));
    expect(performance.now() - started).toBeLessThan(500);
  });

  it("writes non-ASCII text as entities so the XHTML is plain ASCII", () => {
    const xhtml = richToXhtml([[{ text: "日本 é" }]], { size: 12, colour: "#000000", family: "Helvetica" });
    expect(xhtml).toContain("&#26085;&#26412; &#233;");
    expect(/^[\x20-\x7e]*$/.test(xhtml)).toBe(true);
    expect(plainOf(parseRichHtml(xhtml))).toBe("日本 é");
  });
});

describe("whitespace in markup", () => {
  it("turns a line break into one space and scans a long run of spaces in linear time", () => {
    expect(plainOf(parseRichHtml("<p>a   \n   b</p>"))).toBe("a b");
    const started = performance.now();
    parseRichHtml(`<p>${" ".repeat(400_000)}x</p>`);
    expect(performance.now() - started).toBeLessThan(500);
  });
});
