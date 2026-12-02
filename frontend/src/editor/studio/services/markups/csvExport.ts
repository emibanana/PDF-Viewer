import {
  columnDisplayText,
  markupColumn,
  type MarkupColumnId,
  type MarkupTextFormat,
} from "@editor/services/markups/markupColumns";
import {
  MIXED_UNITS,
  computeTotals,
  groupBySubject,
  parseFieldNumber,
  type MarkupRow,
  type MarkupTotals,
} from "@editor/services/markups/markupRows";
import { formatNumber } from "@editor/services/markups/measureMath";

export interface CsvLabels {
  /** Header of the first column, which tells markup, subtotal and total rows apart. */
  rowType: string;
  markup: string;
  subtotal: string;
  total: string;
  /** Header of the group column that stands in for Subject when that column is not exported. */
  group: string;
  /** Unit cell of a subtotal that adds values in different units. */
  mixedUnits: string;
}

export interface CsvColumn {
  id: MarkupColumnId;
  header: string;
}

export interface MarkupsCsvInput {
  /** The visible columns, in display order. */
  columns: readonly CsvColumn[];
  /** The rows to export, already filtered and sorted. */
  rows: readonly MarkupRow[];
  groupBySubject: boolean;
  /** True when the grid lists subjects Z to A. */
  subjectDescending?: boolean;
  labels: CsvLabels;
  format: Pick<MarkupTextFormat, "typeName" | "statusName">;
}

export const CSV_BOM = "﻿";
const LINE_BREAK = "\r\n";

/** Spreadsheet programs run a cell that starts with one of these as a formula; PDF text is not trusted. */
const FORMULA_PREFIX = /^[=+\-@\t\r]/;

/** RFC 4180: a field with a comma, quote or line break is quoted and its quotes doubled. */
export function csvField(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

const pad = (value: number) => String(value).padStart(2, "0");

/** `2026-11-27 08:52:39` in local time, which Excel reads as a date. */
export function formatCsvDate(time: number): string {
  const date = new Date(time);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function textCell(value: string): string {
  return FORMULA_PREFIX.test(value) ? `'${value}` : value;
}

/** One cell of the exported table; `number` marks a plain decimal a spreadsheet should read as a number. */
export interface TableCell {
  text: string;
  number?: boolean;
}

export type TableRowKind = "header" | "markup" | "subtotal" | "total";

export interface MarkupsTable {
  rows: { kind: TableRowKind; cells: TableCell[] }[];
}

const plain = (text: string): TableCell => ({ text });
const numeric = (text: string): TableCell => (text === "" ? { text } : { text, number: true });

function markupCells(row: MarkupRow, columns: readonly CsvColumn[], format: MarkupsCsvInput["format"]): TableCell[] {
  const textFormat: MarkupTextFormat = { ...format, date: formatCsvDate };
  return columns.map(({ id }) => {
    const spec = markupColumn(id);
    if (id === "angle") return numeric(row.angle === null ? "" : formatNumber(row.angle, 1));
    const text = columnDisplayText(row, id, textFormat);
    if (spec?.kind === "number") return spec.field && parseFieldNumber(text) === null ? plain(textCell(text)) : numeric(text);
    return plain(textCell(text));
  });
}

function totalCells(columns: readonly CsvColumn[], totals: MarkupTotals, subjectText: string, labels: CsvLabels): TableCell[] {
  return columns.map(({ id }) => {
    if (id === "subject") return plain(textCell(subjectText));
    if (id === "unit") return plain(totals.unit === MIXED_UNITS ? labels.mixedUnits : (totals.unit ?? ""));
    const spec = markupColumn(id);
    if (spec?.field && spec.kind === "number") {
      const sum = totals.fieldSums[id];
      return numeric(sum === undefined ? "" : String(Math.round(sum * 1e6) / 1e6));
    }
    const quantity = spec?.total;
    if (!quantity) return plain("");
    const sum = totals.sums[quantity];
    if (sum === null || sum === MIXED_UNITS) return plain("");
    return numeric(quantity === "count" ? String(sum.value) : formatNumber(sum.value, totals.precision));
  });
}

/**
 * The Markups List as a table: a "Row type" column first, then the visible columns. Grouped
 * export puts a subtotal row before each group's markups, ungrouped export has none, and a
 * total row closes it either way. Numbers are plain decimals with `.`, units are in the Unit
 * column. A text cell that would start a spreadsheet formula gets a leading apostrophe.
 */
export function buildMarkupsTable(input: MarkupsCsvInput): MarkupsTable {
  const { columns, rows, labels, format } = input;
  const numberFields = columns.flatMap(({ id }) => {
    const spec = markupColumn(id);
    return spec?.field && spec.kind === "number" ? [id] : [];
  });
  const groupColumn = input.groupBySubject && !columns.some(({ id }) => id === "subject");
  const table: MarkupsTable = { rows: [] };

  table.rows.push({
    kind: "header",
    cells: [
      plain(labels.rowType),
      ...(groupColumn ? [plain(labels.group)] : []),
      ...columns.map(({ header }) => plain(header)),
    ],
  });

  const pushRow = (kind: TableRowKind, label: string, group: string, cells: TableCell[]) =>
    table.rows.push({ kind, cells: groupColumn ? [plain(label), plain(group), ...cells] : [plain(label), ...cells] });

  if (input.groupBySubject) {
    for (const group of groupBySubject(rows, input.subjectDescending, numberFields)) {
      pushRow(
        "subtotal",
        labels.subtotal,
        textCell(group.subject),
        totalCells(columns, group.totals, `${group.subject} (${group.rows.length})`, labels),
      );
      for (const row of group.rows) pushRow("markup", labels.markup, textCell(group.subject), markupCells(row, columns, format));
    }
  } else {
    for (const row of rows) pushRow("markup", labels.markup, "", markupCells(row, columns, format));
  }

  const grand = computeTotals(rows, numberFields);
  pushRow("total", labels.total, "", totalCells(columns, grand, `${labels.total} (${rows.length})`, labels));
  return table;
}

/** CSV text of {@link buildMarkupsTable}, starting with a byte order mark so Excel reads it as UTF-8, lines ending in CRLF. */
export function buildMarkupsCsv(input: MarkupsCsvInput): string {
  const { rows } = buildMarkupsTable(input);
  return CSV_BOM + rows.map((row) => row.cells.map((cell) => csvField(cell.text)).join(",")).join(LINE_BREAK) + LINE_BREAK;
}

/** `Plan.pdf` becomes `Plan - Markups.csv`; characters Windows forbids in a file name are replaced. */
export function defaultCsvFileName(pdfName: string | null | undefined, suffix = "Markups", extension = "csv"): string {
  const stem = (pdfName ?? "")
    .replace(/\.pdf$/i, "")
    .replace(/[\\/:*?"<>|]+/g, "_")
    .trim();
  return stem ? `${stem} - ${suffix}.${extension}` : `${suffix}.${extension}`;
}
