import { afterEach, describe, expect, it } from "vitest";
import { PdfAnnotationSubtype } from "@embedpdf/models";
import { resetCustomColumnsForTests, sanitizeCustomColumns } from "./customColumns";
import { buildMarkupsTable } from "./csvExport";
import { columnDisplayText, columnSortValue, markupColumn } from "./markupColumns";
import { relativeCutout } from "./markupModel";
import {
  buildMarkupRows,
  computeTotals,
  parseFieldNumber,
  readMarkupFields,
  withMarkupField,
  type MarkupRowSource,
} from "./markupRows";
import { computeMeasurement } from "./measureMath";
import { buildSheetXml, columnLetter, sheetName } from "./xlsxExport";

const metres = { factor: 1, ratio: 1, unit: "m" };
const options = { scaleFor: () => metres, typeName: (type: string) => type };
const format = { typeName: (row: { type: string }) => row.type, statusName: (status: string) => status };

const square = (x: number, y: number, side: number) => [
  { x, y },
  { x: x + side, y },
  { x: x + side, y: y + side },
  { x, y: y + side },
];

const count = (id: string, subject = "Doors"): MarkupRowSource => ({
  id,
  pageIndex: 0,
  type: PdfAnnotationSubtype.POLYGON,
  vertices: square(0, 0, 2),
  contents: "1",
  subject,
  custom: { markup: { v: 1, kind: "count" } },
});

afterEach(() => resetCustomColumnsForTests());

describe("cutouts", () => {
  it("takes holes out of the area and adds their edges to the perimeter", () => {
    const outline = square(10, 10, 10);
    const annotation = {
      type: PdfAnnotationSubtype.POLYGON,
      vertices: outline,
      custom: {
        markup: {
          v: 1,
          kind: "area",
          cutouts: [relativeCutout({ type: PdfAnnotationSubtype.POLYGON, vertices: outline }, square(12, 12, 2))],
        },
      },
    };
    const measurement = computeMeasurement(annotation, metres);
    expect(measurement?.area).toBeCloseTo(100 - 4);
    expect(measurement?.perimeter).toBeCloseTo(40 + 8);
    expect(measurement?.cutouts).toBe(1);
  });

  it("keeps the holes in place when the whole markup moves", () => {
    const outline = square(10, 10, 10);
    const hole = relativeCutout({ type: PdfAnnotationSubtype.POLYGON, vertices: outline }, square(12, 12, 2));
    const moved = {
      type: PdfAnnotationSubtype.POLYGON,
      vertices: square(110, 10, 10),
      custom: { markup: { v: 1, kind: "volume", depth: 2, cutouts: [hole] } },
    };
    expect(computeMeasurement(moved, metres)?.volume).toBeCloseTo((100 - 4) * 2);
  });
});

describe("count and angle rows", () => {
  it("counts each symbol once and ignores the group total Bluebeam writes in /Contents", () => {
    const rows = buildMarkupRows([count("a"), count("b"), { ...count("c"), contents: "6" }], options);
    expect(rows.map((row) => row.count)).toEqual([1, 1, 1]);
    expect(rows[0].unit).toBe("");
    const totals = computeTotals(rows);
    expect(totals.sums.count).toEqual({ value: 3, unit: "" });
  });

  it("shows an angle in degrees", () => {
    const [row] = buildMarkupRows(
      [
        {
          id: "angle",
          pageIndex: 0,
          type: PdfAnnotationSubtype.POLYLINE,
          vertices: [
            { x: 10, y: 0 },
            { x: 0, y: 0 },
            { x: 0, y: 10 },
          ],
          custom: { markup: { v: 1, kind: "angle" } },
        },
      ],
      options,
    );
    expect(row.angle).toBeCloseTo(90);
    expect(columnDisplayText(row, "angle", { ...format, date: String })).toBe("90.0°");
  });
});

describe("custom columns", () => {
  it("keeps only usable definitions", () => {
    expect(
      sanitizeCustomColumns([
        { id: "custom:a", name: " Cost ", type: "number" },
        { id: "custom:a", name: "Duplicate", type: "text" },
        { id: "subject", name: "Not custom", type: "text" },
        { id: "custom:b", name: "", type: "text" },
        { id: "custom:c", name: "Trade", type: "choice", choices: ["Electrical", "", "Electrical", 3] },
      ]),
    ).toEqual([
      { id: "custom:a", name: "Cost", type: "number" },
      { id: "custom:c", name: "Trade", type: "choice", choices: ["Electrical"] },
    ]);
  });

  it("stores values on the annotation next to other custom data and clears them", () => {
    const custom = withMarkupField({ markup: { v: 1, kind: "count" } }, "custom:a", "12.5");
    expect(readMarkupFields(custom)).toEqual({ "custom:a": "12.5" });
    expect(custom.markup).toEqual({ v: 1, kind: "count" });
    expect(withMarkupField(custom, "custom:a", "")).toEqual({ markup: { v: 1, kind: "count" } });
  });

  it("sums number columns, reading a comma as the decimal mark, and sorts them as numbers", () => {
    resetCustomColumnsForTests([{ id: "custom:cost", name: "Cost", type: "number" }]);
    const rows = buildMarkupRows(
      [
        { ...count("a"), custom: withMarkupField(count("a").custom, "custom:cost", "2,5") },
        { ...count("b"), custom: withMarkupField(count("b").custom, "custom:cost", "10") },
        { ...count("c"), custom: withMarkupField(count("c").custom, "custom:cost", "n/a") },
      ],
      options,
    );
    expect(computeTotals(rows, ["custom:cost"]).fieldSums).toEqual({ "custom:cost": 12.5 });
    expect(columnSortValue(rows[1], "custom:cost")).toBe(10);
    expect(markupColumn("custom:cost")?.defaultLabel).toBe("Cost");
    expect(parseFieldNumber("1.2.3")).toBeNull();
  });
});

describe("xlsx", () => {
  it("names columns past Z", () => {
    expect(columnLetter(0)).toBe("A");
    expect(columnLetter(25)).toBe("Z");
    expect(columnLetter(26)).toBe("AA");
    expect(columnLetter(701)).toBe("ZZ");
  });

  it("keeps sheet names legal", () => {
    expect(sheetName("a/b:c*d?[e]")).toBe("a b c d  e");
    expect(sheetName("")).toBe("Markups");
    expect(sheetName("x".repeat(40))).toHaveLength(31);
  });

  it("writes numbers as numbers, text as inline strings and drops the CSV formula guard", () => {
    const table = buildMarkupsTable({
      columns: [
        { id: "subject", header: "Subject" },
        { id: "count", header: "Count" },
        { id: "comments", header: "Comments" },
      ],
      rows: buildMarkupRows([{ ...count("a"), contents: "=SUM(A1)" }], options),
      groupBySubject: false,
      labels: {
        rowType: "Row type",
        markup: "Markup",
        subtotal: "Subtotal",
        total: "Total",
        group: "Group",
        mixedUnits: "mixed",
      },
      format,
    });
    const xml = buildSheetXml(table);
    expect(xml).toContain('<c r="C2"><v>1</v></c>');
    expect(xml).toContain('<t xml:space="preserve">=SUM(A1)</t>');
    expect(xml).toContain('<c r="C3" s="1"><v>1</v></c>');
    expect(xml).not.toMatch(/<f>/);
  });
});
