/**
 * Local export of a filled form's data: one record, field names as columns.
 * Buttons and signatures carry no data and are left out.
 */
import { exportCellText } from "@editor/tools/formFill/formValues";
import type { FormField } from "@editor/tools/formFill/types";

type ExportField = Pick<FormField, "name" | "type" | "multiSelect">;

function dataFields<T extends ExportField>(fields: readonly T[]): T[] {
  return fields.filter((f) => f.type !== "button" && f.type !== "signature");
}

function cells(
  fields: readonly ExportField[],
  values: Record<string, string>,
): { header: string[]; row: string[] } {
  const used = dataFields(fields);
  return {
    header: used.map((f) => f.name),
    row: used.map((f) => exportCellText(f, values[f.name] ?? "")),
  };
}

function csvCell(text: string): string {
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** RFC 4180 CSV with a UTF-8 byte order mark so Excel reads non-ASCII text correctly. */
export function formValuesToCsv(
  fields: readonly ExportField[],
  values: Record<string, string>,
): Blob {
  const { header, row } = cells(fields, values);
  const text = [header, row].map((r) => r.map(csvCell).join(",")).join("\r\n");
  return new Blob(["﻿", text, "\r\n"], { type: "text/csv;charset=utf-8" });
}

/** Field name → value; a multi-select value is an array of its selections. */
export function formValuesToJson(
  fields: readonly ExportField[],
  values: Record<string, string>,
): Blob {
  const data: Record<string, string | string[]> = {};
  for (const f of dataFields(fields)) {
    const raw = values[f.name] ?? "";
    data[f.name] =
      f.type === "listbox" && f.multiSelect
        ? exportCellText(f, raw)
            .split("; ")
            .filter((v) => v !== "")
        : raw;
  }
  return new Blob([JSON.stringify(data, null, 2)], {
    type: "application/json",
  });
}

function xmlEscape(text: string): string {
  // Characters XML 1.0 forbids would make Excel reject the whole workbook.
  const clean = [...text]
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return code > 0x1f || code === 0x09 || code === 0x0a || code === 0x0d;
    })
    .join("");
  return clean
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Spreadsheet column letters: 0 → A, 26 → AA. */
export function columnName(index: number): string {
  let n = index;
  let name = "";
  do {
    name = String.fromCharCode(65 + (n % 26)) + name;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return name;
}

const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const MAIN_NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const REL_NS =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PKG_REL_NS =
  "http://schemas.openxmlformats.org/package/2006/relationships";

function sheetXml(rows: string[][]): string {
  const body = rows
    .map((row, r) => {
      const cs = row
        .map(
          (text, c) =>
            `<c r="${columnName(c)}${r + 1}" t="inlineStr"><is><t xml:space="preserve">${xmlEscape(text)}</t></is></c>`,
        )
        .join("");
      return `<row r="${r + 1}">${cs}</row>`;
    })
    .join("");
  return `${XML_HEAD}<worksheet xmlns="${MAIN_NS}"><sheetData>${body}</sheetData></worksheet>`;
}

/** A minimal single-sheet workbook; every cell is text so IDs and leading zeros survive. */
export async function formValuesToXlsx(
  fields: readonly ExportField[],
  values: Record<string, string>,
): Promise<Blob> {
  const { default: JSZip } = await import("jszip");
  const { header, row } = cells(fields, values);
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    `${XML_HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,
  );
  zip.file(
    "_rels/.rels",
    `${XML_HEAD}<Relationships xmlns="${PKG_REL_NS}"><Relationship Id="rId1" Type="${REL_NS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  );
  zip.file(
    "xl/workbook.xml",
    `${XML_HEAD}<workbook xmlns="${MAIN_NS}" xmlns:r="${REL_NS}"><sheets><sheet name="Form data" sheetId="1" r:id="rId1"/></sheets></workbook>`,
  );
  zip.file(
    "xl/_rels/workbook.xml.rels",
    `${XML_HEAD}<Relationships xmlns="${PKG_REL_NS}"><Relationship Id="rId1" Type="${REL_NS}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
  );
  zip.file("xl/worksheets/sheet1.xml", sheetXml([header, row]));
  return zip.generateAsync({
    type: "blob",
    mimeType:
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    compression: "DEFLATE",
  });
}
