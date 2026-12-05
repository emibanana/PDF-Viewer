import { describe, it, expect } from "vitest";
import JSZip from "jszip";
import {
  columnName,
  formValuesToCsv,
  formValuesToJson,
  formValuesToXlsx,
} from "@editor/tools/formFill/formExport";
import { encodeMultiValue } from "@editor/tools/formFill/formValues";

const fields = [
  { name: "name", type: "text" as const, multiSelect: false },
  { name: "notes", type: "text" as const, multiSelect: false },
  { name: "tags", type: "listbox" as const, multiSelect: true },
  { name: "go", type: "button" as const, multiSelect: false },
  { name: "sig", type: "signature" as const, multiSelect: false },
];
const values = {
  name: 'Ada "the" Countess',
  notes: "line1\nline2, with comma & <tag>",
  tags: encodeMultiValue(["a, b", "c"]),
  go: "",
};

// jsdom's Blob has no text() or arrayBuffer().
function read<T extends string | ArrayBuffer>(
  start: (reader: FileReader) => void,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as T);
    reader.onerror = () => reject(reader.error);
    start(reader);
  });
}
const text = (blob: Blob) => read<string>((r) => r.readAsText(blob));
const buffer = (blob: Blob) =>
  read<ArrayBuffer>((r) => r.readAsArrayBuffer(blob));

describe("formValuesToCsv", () => {
  it("writes a header and one record, quoting what needs it", async () => {
    const blob = formValuesToCsv(fields, values);
    // readAsText drops the byte order mark, so check it on the bytes.
    expect([...new Uint8Array(await buffer(blob)).slice(0, 3)]).toEqual([
      0xef, 0xbb, 0xbf,
    ]);
    expect(await text(blob)).toBe(
      'name,notes,tags\r\n"Ada ""the"" Countess","line1\nline2, with comma & <tag>","a, b; c"\r\n',
    );
  });
});

describe("formValuesToJson", () => {
  it("keeps multi-select values as arrays and leaves out buttons", async () => {
    const parsed = JSON.parse(await text(formValuesToJson(fields, values)));
    expect(Object.keys(parsed)).toEqual(["name", "notes", "tags"]);
    expect(parsed.tags).toEqual(["a, b", "c"]);
    expect(parsed.name).toBe('Ada "the" Countess');
  });
});

describe("formValuesToXlsx", () => {
  it("builds a workbook whose sheet holds the header and the values", async () => {
    const blob = await formValuesToXlsx(fields, values);
    const zip = await JSZip.loadAsync(await buffer(blob));
    expect(Object.keys(zip.files)).toEqual(
      expect.arrayContaining([
        "[Content_Types].xml",
        "_rels/.rels",
        "xl/workbook.xml",
        "xl/_rels/workbook.xml.rels",
        "xl/worksheets/sheet1.xml",
      ]),
    );
    const sheet = await zip.file("xl/worksheets/sheet1.xml")!.async("string");
    expect(sheet).toContain('<c r="A1" t="inlineStr">');
    expect(sheet).toContain(">name</t>");
    expect(sheet).toContain("Ada &quot;the&quot; Countess");
    expect(sheet).toContain("with comma &amp; &lt;tag&gt;");
    expect(sheet).toContain(">a, b; c</t>");
    expect(sheet).toContain('<c r="C2"');
    expect(sheet).not.toContain("sig");
  });

  it("strips characters XML cannot carry", async () => {
    const blob = await formValuesToXlsx(
      [{ name: "n", type: "text", multiSelect: false }],
      { n: "a\u0001b" },
    );
    const zip = await JSZip.loadAsync(await buffer(blob));
    const sheet = await zip.file("xl/worksheets/sheet1.xml")!.async("string");
    expect(sheet).toContain(">ab</t>");
  });
});

describe("columnName", () => {
  it("counts in spreadsheet letters", () => {
    expect([0, 25, 26, 27, 701, 702].map(columnName)).toEqual([
      "A",
      "Z",
      "AA",
      "AB",
      "ZZ",
      "AAA",
    ]);
  });
});
