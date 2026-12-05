import { describe, expect, it, vi, beforeEach } from "vitest";
import type { Mock } from "vitest";

vi.mock("@editor/services/documentBytesCache", () => ({
  getDocumentBytes: vi.fn(),
}));

vi.mock("@editor/services/pdfiumScanQueue", () => ({
  runPdfiumScan: (task: () => Promise<unknown>) => task(),
}));

vi.mock("@editor/services/documentFormProbe", () => ({
  documentHasFormFields: vi.fn(async () => false),
}));

vi.mock("@editor/services/pdfiumService", () => ({
  PDF_FORM_FIELD_TYPE: new Proxy({}, { get: (_target, prop) => String(prop) }),
  extractFormFields: vi.fn(async () => []),
  openRawDocumentSafe: vi.fn(async () => 1),
  closeDocAndFreeBuffer: vi.fn(),
  getPdfiumModule: vi.fn(async () => ({
    FPDF_CloseDocument: vi.fn(),
    PDFiumExt_OpenFormFillInfo: vi.fn(() => 1),
    PDFiumExt_InitFormFillEnvironment: vi.fn(() => 0),
  })),
}));

import { allowConsole } from "@editor/tests/failOnConsole";

import { getDocumentBytes } from "@editor/services/documentBytesCache";
import { documentHasFormFields } from "@editor/services/documentFormProbe";
import { extractFormFields } from "@editor/services/pdfiumService";
import {
  PdfiumFormProvider,
  toFormField,
} from "@editor/tools/formFill/providers/PdfiumFormProvider";

describe("PdfiumFormProvider", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (documentHasFormFields as Mock).mockResolvedValue(false);
  });

  it("returns [] and skips extraction when the document has no form", async () => {
    (getDocumentBytes as Mock).mockResolvedValue(new ArrayBuffer(16));

    const provider = new PdfiumFormProvider();
    const fields = await provider.fetchFields(new Blob([]));

    expect(fields).toEqual([]);
    expect(extractFormFields).not.toHaveBeenCalled();
  });

  it("extracts when the probe finds a form the literal scan missed", async () => {
    // qpdf --object-streams=generate hides the catalog, so the byte scan is
    // not proof of absence; the catalog probe is.
    (getDocumentBytes as Mock).mockResolvedValue(new ArrayBuffer(16));
    (documentHasFormFields as Mock).mockResolvedValue(true);

    const provider = new PdfiumFormProvider();
    await provider.fetchFields(new Blob([]));

    expect(extractFormFields).toHaveBeenCalledTimes(1);
  });

  it("characterizes field mapping: transforms PdfiumFormField into FormField model", async () => {
    const bytes = new TextEncoder().encode("/AcroForm");
    (documentHasFormFields as Mock).mockResolvedValue(true);
    (getDocumentBytes as Mock).mockResolvedValue(bytes.buffer);
    (extractFormFields as Mock).mockResolvedValue([
      {
        name: "form.text1",
        type: "TEXTFIELD",
        value: "sample text",
        isChecked: false,
        isReadOnly: false,
        isRequired: true,
        flags: 0x1000, // multiline bit
        options: [],
        widgets: [
          { pageIndex: 0, x: 50, y: 100, width: 200, height: 30, fontSize: 12 },
        ],
      },
      {
        name: "form.check1",
        type: "CHECKBOX",
        value: "",
        isChecked: true,
        isReadOnly: true,
        isRequired: false,
        flags: 0,
        options: [],
        widgets: [
          {
            pageIndex: 0,
            x: 50,
            y: 150,
            width: 15,
            height: 15,
            exportValue: "CustomVal",
          },
        ],
      },
      {
        name: "form.empty_no_widgets",
        type: "TEXTFIELD",
        value: "",
        isChecked: false,
        isReadOnly: false,
        isRequired: false,
        flags: 0,
        options: [],
        widgets: [],
      },
    ]);

    const provider = new PdfiumFormProvider();
    const fields = await provider.fetchFields(new Blob([bytes]));

    expect(fields).toHaveLength(2); // empty widgets field filtered out
    expect(fields[0]).toMatchObject({
      name: "form.text1",
      label: "text1",
      type: "text",
      value: "sample text",
      required: true,
      readOnly: false,
      multiline: true,
      widgets: [
        { pageIndex: 0, x: 50, y: 100, width: 200, height: 30, fontSize: 12 },
      ],
    });
    expect(fields[1]).toMatchObject({
      name: "form.check1",
      label: "check1",
      type: "checkbox",
      value: "CustomVal",
      required: false,
      readOnly: true,
      multiline: false,
      widgets: [
        {
          pageIndex: 0,
          x: 50,
          y: 150,
          width: 15,
          height: 15,
          exportValue: "CustomVal",
        },
      ],
    });
  });

  it("returns empty array and does not throw when getDocumentBytes fails", async () => {
    allowConsole.warn(/Failed to extract form fields/);
    (getDocumentBytes as Mock).mockRejectedValue(new Error("Disk error"));

    const provider = new PdfiumFormProvider();
    const fields = await provider.fetchFields(new Blob([]));
    expect(fields).toEqual([]);
  });
});

describe("toFormField flags", () => {
  const base = {
    name: "f",
    value: "",
    isChecked: false,
    isReadOnly: false,
    isRequired: false,
    options: [],
  };
  const widget = {
    pageIndex: 0,
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    cropBoxHeight: 792,
  };

  it("takes multiSelect from the MultiSelect flag, not the list box type", () => {
    const single = toFormField({
      ...base,
      type: "LISTBOX" as never,
      flags: 0,
      widgets: [widget],
    });
    const multi = toFormField({
      ...base,
      type: "LISTBOX" as never,
      flags: 0x200000,
      widgets: [widget],
    });
    expect(single.multiSelect).toBe(false);
    expect(multi.multiSelect).toBe(true);
  });

  it("encodes the selected options of a multi-select as export values", () => {
    const field = toFormField(
      {
        ...base,
        type: "LISTBOX" as never,
        flags: 0x200000,
        options: [
          { label: "Red", isSelected: true },
          { label: "Green", isSelected: false },
          { label: "Blue, dark", isSelected: true },
        ],
        widgets: [widget],
      },
      {
        exportValues: ["r", "g", "b,d"],
        displayValues: ["Red", "Green", "Blue, dark"],
      },
    );
    expect(JSON.parse(field.value)).toEqual(["r", "b,d"]);
  });

  it("reads the combo Edit flag, MaxLen, Comb and Password", () => {
    expect(
      toFormField({
        ...base,
        type: "COMBOBOX" as never,
        flags: 0x40000,
        widgets: [widget],
      }).editable,
    ).toBe(true);
    expect(
      toFormField({
        ...base,
        type: "COMBOBOX" as never,
        flags: 0,
        widgets: [widget],
      }).editable,
    ).toBe(false);

    const comb = toFormField({
      ...base,
      type: "TEXTFIELD" as never,
      flags: 0x1000000 | 0x2000,
      maxLength: 8,
      widgets: [widget],
    });
    expect(comb).toMatchObject({ comb: true, password: true, maxLength: 8 });

    // Comb without a MaxLen has no cells to spread over.
    expect(
      toFormField({
        ...base,
        type: "TEXTFIELD" as never,
        flags: 0x1000000,
        widgets: [widget],
      }).comb,
    ).toBe(false);
  });

  it("carries the CropBox height onto every widget", () => {
    const field = toFormField({
      ...base,
      type: "TEXTFIELD" as never,
      flags: 0,
      widgets: [{ ...widget, cropBoxHeight: 500 }],
    });
    expect(field.widgets?.[0].cropBoxHeight).toBe(500);
  });

  it("uses export values for radio values and for the selection", () => {
    const field = toFormField({
      ...base,
      type: "RADIOBUTTON" as never,
      flags: 0,
      widgets: [
        { ...widget, exportValue: "Red", isChecked: false },
        { ...widget, exportValue: "Green", isChecked: true },
      ],
    });
    expect(field.value).toBe("Green");
    expect(field.widgets?.map((w) => w.exportValue)).toEqual(["Red", "Green"]);
  });

  it("falls back to widget indices when radio export values collide", () => {
    const field = toFormField({
      ...base,
      type: "RADIOBUTTON" as never,
      flags: 0,
      widgets: [
        { ...widget, exportValue: "Yes", isChecked: false },
        { ...widget, exportValue: "Yes", isChecked: true },
      ],
    });
    expect(field.value).toBe("1");
    expect(field.widgets?.map((w) => w.exportValue)).toEqual(["0", "1"]);
  });
});

describe("button actions", () => {
  it("never reports a JavaScript or SubmitForm action as runnable", async () => {
    const { PDFDocument, PDFName, PDFString } = await import("@cantoo/pdf-lib");
    const doc = await PDFDocument.create();
    const page = doc.addPage([200, 200]);
    const form = doc.getForm();
    const mk = (name: string, action: Record<string, unknown>) => {
      const button = form.createButton(name);
      button.addToPage("x", page);
      const dict = (
        button as unknown as {
          acroField: { dict: import("@cantoo/pdf-lib").PDFDict };
        }
      ).acroField.dict;
      dict.set(PDFName.of("A"), doc.context.obj(action));
    };
    mk("js", { S: PDFName.of("JavaScript"), JS: PDFString.of("app.alert(1)") });
    mk("uri", {
      S: PDFName.of("URI"),
      URI: PDFString.of("https://example.com"),
    });
    mk("reset", { S: PDFName.of("ResetForm") });
    mk("submit", {
      S: PDFName.of("SubmitForm"),
      F: PDFString.of("https://x.test"),
    });
    const bytes = (await doc.save()).buffer as ArrayBuffer;

    const provider = new PdfiumFormProvider();
    const info = await (
      provider as unknown as {
        extractButtonInfo: (
          data: ArrayBuffer,
          fields: unknown[],
        ) => Promise<Map<string, { action?: { type: string; url?: string } }>>;
      }
    ).extractButtonInfo(
      bytes,
      ["js", "uri", "reset", "submit"].map((name) => ({
        name,
        type: "PUSHBUTTON",
      })),
    );
    expect(info.get("js")?.action).toEqual({ type: "unsupported" });
    expect(info.get("submit")?.action).toEqual({ type: "unsupported" });
    expect(info.get("reset")?.action).toEqual({ type: "resetForm" });
    expect(info.get("uri")?.action).toEqual({
      type: "uri",
      url: "https://example.com",
    });
  });
});
