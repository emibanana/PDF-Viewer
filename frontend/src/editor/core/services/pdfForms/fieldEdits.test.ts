// @vitest-environment node
import { describe, expect, it } from "vitest";
import { PDFDocument, PDFName, PDFDict } from "@cantoo/pdf-lib";
import { applyFieldEdits } from "@editor/services/pdfForms/fieldEdits";
import {
  buttonActionToSpec,
  parseButtonActionSpec,
} from "@editor/services/pdfForms/buttonAction";
import type { NewFieldDefinition } from "@editor/tools/formFill/types";

async function blankPdf(withCropBox = false): Promise<Blob> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 500]);
  if (withCropBox) page.setCropBox(50, 60, 300, 400);
  doc.addPage([400, 500]);
  return new Blob([new Uint8Array(await doc.save())]);
}

async function open(blob: Blob) {
  return PDFDocument.load(await blob.arrayBuffer());
}

const box = { pageIndex: 0, x: 10, y: 20, width: 100, height: 24 };
const def = (
  type: NewFieldDefinition["type"],
  name: string,
  extra: Partial<NewFieldDefinition> = {},
): NewFieldDefinition => ({ type, name, ...box, ...extra });

describe("applyFieldEdits: add", () => {
  it("writes every field type", async () => {
    const result = await applyFieldEdits(await blankPdf(), {
      add: [
        def("text", "name", {
          maxLength: 10,
          required: true,
          tooltip: "Your name",
        }),
        def("checkbox", "agree", { defaultValue: "Yes" }),
        def("combobox", "city", {
          options: ["Paris", "Rome"],
          defaultValue: "Rome",
        }),
        def("listbox", "tags", {
          options: ["a, b", "c"],
          multiSelect: true,
          defaultValue: JSON.stringify(["a, b"]),
        }),
        def("radio", "color", {
          height: 90,
          options: ["Red", "Green", "Blue"],
          defaultValue: "Green",
        }),
        def("button", "go", { label: "Reset", buttonAction: "reset" }),
        def("signature", "sign"),
      ],
    });
    expect(result.skippedTotal).toBe(0);

    const form = (await open(result.blob)).getForm();
    const kinds = Object.fromEntries(
      form.getFields().map((f) => [f.getName(), f.constructor.name]),
    );
    expect(kinds).toEqual({
      name: "PDFTextField",
      agree: "PDFCheckBox",
      city: "PDFDropdown",
      tags: "PDFOptionList",
      color: "PDFRadioGroup",
      go: "PDFButton",
      sign: "PDFSignature",
    });
    expect(form.getTextField("name").getMaxLength()).toBe(10);
    expect(form.getTextField("name").isRequired()).toBe(true);
    expect(form.getCheckBox("agree").isChecked()).toBe(true);
    expect(form.getDropdown("city").getSelected()).toEqual(["Rome"]);
    expect(form.getOptionList("tags").getSelected()).toEqual(["a, b"]);
    expect(form.getRadioGroup("color").getOptions()).toEqual([
      "Red",
      "Green",
      "Blue",
    ]);
    expect(form.getRadioGroup("color").getSelected()).toBe("Green");
    expect(form.getRadioGroup("color").acroField.getWidgets()).toHaveLength(3);
  });

  it("places widgets relative to the CropBox", async () => {
    const result = await applyFieldEdits(await blankPdf(true), {
      add: [def("text", "t")],
    });
    const widget = (await open(result.blob))
      .getForm()
      .getTextField("t")
      .acroField.getWidgets()[0];
    expect(widget.getRectangle()).toMatchObject({
      x: 60,
      y: 80,
      width: 100,
      height: 24,
    });
  });

  it("puts a field on the requested page", async () => {
    const result = await applyFieldEdits(await blankPdf(), {
      add: [def("text", "second", { pageIndex: 1 })],
    });
    const doc = await open(result.blob);
    expect(doc.getPage(0).node.Annots()?.size() ?? 0).toBe(0);
    expect(doc.getPage(1).node.Annots()?.size()).toBe(1);
  });

  it("writes only declarative button actions", async () => {
    const result = await applyFieldEdits(await blankPdf(), {
      add: [
        def("button", "r", { buttonAction: "reset" }),
        def("button", "p", { buttonAction: "print" }),
        def("button", "u", { buttonAction: "uri:https://example.com" }),
        def("button", "s", { buttonAction: "submit:https://example.com" }),
        def("button", "j", { buttonAction: "javascript:app.alert(1)" }),
        def("button", "bad", { buttonAction: "uri:javascript:alert(1)" }),
      ],
    });
    expect(result.skipped.map((s) => s.target).sort()).toEqual([
      "bad",
      "j",
      "s",
    ]);
    const form = (await open(result.blob)).getForm();
    const actionOf = (name: string) => {
      const dict = form.getButton(name).acroField.getWidgets()[0].dict;
      const a = dict.lookup(PDFName.of("A"), PDFDict);
      return a.lookup(PDFName.of("S"), PDFName).decodeText();
    };
    expect(actionOf("r")).toBe("ResetForm");
    expect(actionOf("p")).toBe("Named");
    expect(actionOf("u")).toBe("URI");
    expect(form.getFieldMaybe("s")).toBeUndefined();
  });

  it("leaves no script anywhere in the output", async () => {
    const result = await applyFieldEdits(await blankPdf(), {
      add: [def("text", "t"), def("button", "b", { buttonAction: "reset" })],
    });
    const text = Buffer.from(await result.blob.arrayBuffer()).toString(
      "latin1",
    );
    expect(text).not.toMatch(/\/JavaScript|\/JS\b|\/SubmitForm/);
  });

  it("reports an edit the document cannot take and applies the rest", async () => {
    const result = await applyFieldEdits(await blankPdf(), {
      add: [
        def("text", "ok"),
        def("text", "ok"),
        def("text", "wrong-page", { pageIndex: 9 }),
        def("text", "cjk", { defaultValue: "日本語" }),
        def("radio", "empty-radio", { options: [] }),
      ],
    });
    expect(result.skippedTotal).toBe(4);
    expect(result.skipped.map((s) => s.operation)).toEqual([
      "add",
      "add",
      "add",
      "add",
    ]);
    const form = (await open(result.blob)).getForm();
    expect(form.getFields().map((f) => f.getName())).toEqual(["ok"]);
  });
});

describe("applyFieldEdits: modify and delete", () => {
  async function withFields() {
    const { blob } = await applyFieldEdits(await blankPdf(), {
      add: [
        def("text", "name"),
        def("combobox", "city", { y: 60, options: ["Paris", "Rome"] }),
        def("radio", "color", {
          y: 100,
          height: 60,
          options: ["Red", "Green"],
        }),
        def("checkbox", "agree", { y: 200 }),
      ],
    });
    return blob;
  }

  it("renames, moves, resizes and flags a field in place", async () => {
    const result = await applyFieldEdits(await withFields(), {
      modify: [
        {
          targetName: "name",
          name: "full-name",
          x: 40,
          y: 300,
          width: 150,
          height: 30,
          required: true,
          readOnly: true,
          tooltip: "Full name",
          maxLength: 8,
        },
      ],
    });
    expect(result.skippedTotal).toBe(0);
    const field = (await open(result.blob)).getForm().getTextField("full-name");
    expect(field.acroField.getWidgets()).toHaveLength(1);
    expect(field.acroField.getWidgets()[0].getRectangle()).toMatchObject({
      x: 40,
      y: 300,
      width: 150,
      height: 30,
    });
    expect(field.isRequired()).toBe(true);
    expect(field.isReadOnly()).toBe(true);
    expect(field.getMaxLength()).toBe(8);
  });

  it("replaces the options of a choice field", async () => {
    const result = await applyFieldEdits(await withFields(), {
      modify: [
        { targetName: "city", options: ["Oslo", "Bern"], defaultValue: "Bern" },
      ],
    });
    const dropdown = (await open(result.blob)).getForm().getDropdown("city");
    expect(dropdown.getOptions()).toEqual(["Oslo", "Bern"]);
    expect(dropdown.getSelected()).toEqual(["Bern"]);
  });

  it("changes a field's type and keeps its place", async () => {
    const result = await applyFieldEdits(await withFields(), {
      modify: [{ targetName: "city", type: "listbox" }],
    });
    expect(result.skippedTotal).toBe(0);
    const form = (await open(result.blob)).getForm();
    const list = form.getOptionList("city");
    expect(list.getOptions()).toEqual(["Paris", "Rome"]);
    expect(list.acroField.getWidgets()[0].getRectangle()).toMatchObject({
      x: 10,
      y: 60,
    });
  });

  it("moves a field to another page", async () => {
    const result = await applyFieldEdits(await withFields(), {
      modify: [{ targetName: "agree", pageIndex: 1 }],
    });
    const doc = await open(result.blob);
    const onPage1 = doc.getPage(1).node.Annots()?.asArray() ?? [];
    expect(onPage1).toHaveLength(1);
    expect(doc.getPage(0).node.Annots()?.size()).toBe(4);
  });

  it("re-spaces radio options from the option size", async () => {
    const result = await applyFieldEdits(await withFields(), {
      modify: [{ targetName: "color", optionSize: 10, optionGap: 5 }],
    });
    const widgets = (await open(result.blob))
      .getForm()
      .getRadioGroup("color")
      .acroField.getWidgets();
    expect(widgets.map((w) => w.getRectangle().width)).toEqual([10, 10]);
    const [a, b] = widgets.map((w) => w.getRectangle());
    expect(a.y - (b.y + b.height)).toBeCloseTo(5, 5);
  });

  it("deletes fields and takes their widgets off the page", async () => {
    const result = await applyFieldEdits(await withFields(), {
      delete: ["name", "color"],
    });
    expect(result.skippedTotal).toBe(0);
    const doc = await open(result.blob);
    expect(
      doc
        .getForm()
        .getFields()
        .map((f) => f.getName())
        .sort(),
    ).toEqual(["agree", "city"]);
    expect(doc.getPage(0).node.Annots()?.size()).toBe(2);
  });

  it("skips unknown targets, duplicate names and submit actions", async () => {
    const result = await applyFieldEdits(await withFields(), {
      delete: ["ghost"],
      modify: [
        { targetName: "ghost", required: true },
        { targetName: "name", name: "city" },
        { targetName: "name", buttonAction: "submit:https://x.test" },
      ],
    });
    expect(result.skipped.map((s) => `${s.operation}:${s.target}`)).toEqual([
      "delete:ghost",
      "modify:ghost",
      "modify:name",
      "modify:name",
    ]);
  });

  it("lets a deleted name be reused by an addition", async () => {
    const result = await applyFieldEdits(await withFields(), {
      delete: ["name"],
      add: [def("checkbox", "name")],
    });
    expect(result.skippedTotal).toBe(0);
    expect(
      (await open(result.blob)).getForm().getCheckBox("name"),
    ).toBeDefined();
  });

  it("caps the listed skips but counts them all", async () => {
    const result = await applyFieldEdits(await blankPdf(), {
      delete: Array.from({ length: 30 }, (_, i) => `ghost${i}`),
    });
    expect(result.skipped).toHaveLength(20);
    expect(result.skippedTotal).toBe(30);
  });
});

describe("button action specs", () => {
  it("maps a PDF action to a spec and back", () => {
    expect(buttonActionToSpec({ type: "resetForm" })).toBe("reset");
    expect(buttonActionToSpec({ type: "named", namedAction: "Print" })).toBe(
      "print",
    );
    expect(
      buttonActionToSpec({ type: "named", namedAction: "NextPage" }),
    ).toBeNull();
    expect(buttonActionToSpec({ type: "uri", url: "https://a.test" })).toBe(
      "uri:https://a.test",
    );
    expect(buttonActionToSpec({ type: "unsupported" })).toBeNull();
    expect(parseButtonActionSpec("")).toEqual({ kind: "none" });
    expect(() => parseButtonActionSpec("submit:https://a.test")).toThrow();
    expect(() => parseButtonActionSpec("uri:javascript:alert(1)")).toThrow();
  });
});

describe("applyFieldEdits: non-Latin text", () => {
  const notoSans = async () =>
    new Uint8Array(
      (await import("node:fs")).readFileSync(
        "public/fonts/NotoSans-Regular.ttf",
      ),
    );

  it("embeds a Unicode font when a value needs one", async () => {
    const result = await applyFieldEdits(
      await blankPdf(),
      { add: [def("text", "city", { defaultValue: "Привет" })] },
      notoSans,
    );
    expect(result.skippedTotal).toBe(0);
    const doc = await open(result.blob);
    expect(doc.getForm().getTextField("city").getText()).toBe("Привет");
  });

  it("skips the edit when the Unicode font cannot load", async () => {
    const result = await applyFieldEdits(
      await blankPdf(),
      { add: [def("text", "city", { defaultValue: "Привет" })] },
      async () => null,
    );
    expect(result.skippedTotal).toBe(1);
    expect(result.skipped[0].target).toBe("city");
  });

  it("does not load the Unicode font for Latin-only text", async () => {
    let loads = 0;
    await applyFieldEdits(
      await blankPdf(),
      { add: [def("text", "plain", { defaultValue: "hello" })] },
      async () => {
        loads++;
        return null;
      },
    );
    expect(loads).toBe(0);
  });
});

describe("applyFieldEdits: rotated pages", () => {
  async function rotatedPdf(angle: number): Promise<Blob> {
    const doc = await PDFDocument.create();
    doc.addPage([400, 500]).setRotation({ type: "degrees", angle } as never);
    return new Blob([new Uint8Array(await doc.save())]);
  }

  const mkRotation = (field: {
    acroField: { getWidgets(): { dict: PDFDict }[] };
  }) =>
    field.acroField
      .getWidgets()[0]
      .dict.lookupMaybe(PDFName.of("MK"), PDFDict)
      ?.get(PDFName.of("R"))
      ?.toString();

  it("gives every field type /MK /R equal to the page rotation", async () => {
    const result = await applyFieldEdits(await rotatedPdf(90), {
      add: [
        def("text", "t"),
        def("checkbox", "c"),
        def("combobox", "d", { options: ["a"] }),
        def("listbox", "l", { options: ["a"] }),
        def("radio", "r", { options: ["a", "b"], height: 60 }),
        def("button", "b", { label: "Go" }),
        def("signature", "s"),
      ],
    });
    expect(result.skippedTotal).toBe(0);
    const form = (await open(result.blob)).getForm();
    for (const field of form.getFields()) {
      expect(mkRotation(field as never), field.getName()).toBe("90");
    }
  });

  it("writes no upright rotation on an unrotated page", async () => {
    const result = await applyFieldEdits(await rotatedPdf(0), {
      add: [def("text", "t"), def("signature", "s")],
    });
    const form = (await open(result.blob)).getForm();
    for (const field of form.getFields()) {
      expect([undefined, "0"]).toContain(mkRotation(field as never));
    }
  });
});

describe("applyFieldEdits: appearance", () => {
  const read = async (blob: Blob, name: string) =>
    (await open(blob)).getForm().getTextField(name);

  it("writes colours, border width and alignment on a new text field", async () => {
    const result = await applyFieldEdits(await blankPdf(), {
      add: [
        def("text", "styled", {
          defaultValue: "hi",
          textColor: "#ff0000",
          fillColor: "#ffff00",
          borderColor: "#0000ff",
          borderWidth: 2,
          textAlign: "center",
        }),
      ],
    });
    expect(result.skippedTotal).toBe(0);
    const field = await read(result.blob, "styled");
    const widget = field.acroField.getWidgets()[0];
    const mk = widget.getAppearanceCharacteristics();
    expect(mk?.getBackgroundColor()).toEqual([1, 1, 0]);
    expect(mk?.getBorderColor()).toEqual([0, 0, 1]);
    expect(widget.getBorderStyle()?.getWidth()).toBe(2);
    expect(field.getAlignment()).toBe(1);
    expect(field.acroField.getDefaultAppearance()).toMatch(/1 0 0 rg/);
  });

  it("restyles an existing field, keeping its font and size", async () => {
    const first = await applyFieldEdits(await blankPdf(), {
      add: [def("text", "t", { fontSize: 14 })],
    });
    const result = await applyFieldEdits(first.blob, {
      modify: [
        {
          targetName: "t",
          textColor: "#00ff00",
          fillColor: "#eeeeee",
          textAlign: "right",
        },
      ],
    });
    expect(result.skippedTotal).toBe(0);
    const field = await read(result.blob, "t");
    expect(field.acroField.getDefaultAppearance()).toMatch(/14 Tf/);
    expect(field.acroField.getDefaultAppearance()).toMatch(/0 1 0 rg/);
    expect(field.getAlignment()).toBe(2);
  });

  it("skips an edit with a bad colour or border width", async () => {
    const result = await applyFieldEdits(await blankPdf(), {
      add: [
        def("text", "a", { textColor: "red" }),
        def("text", "b", { borderWidth: 99 }),
      ],
    });
    expect(result.skippedTotal).toBe(2);
  });
});

describe("applyFieldEdits: tab order", () => {
  const tabs = async (blob: Blob, index: number) =>
    (await open(blob)).getPage(index).node.get(PDFName.of("Tabs"))?.toString();

  it("defaults pages that get fields to row order and leaves the others alone", async () => {
    const result = await applyFieldEdits(await blankPdf(), {
      add: [def("text", "t")],
    });
    expect(await tabs(result.blob, 0)).toBe("/R");
    expect(await tabs(result.blob, 1)).toBeUndefined();
  });

  it("uses the requested order, and keeps an existing one otherwise", async () => {
    const column = await applyFieldEdits(await blankPdf(), {
      add: [def("text", "t")],
      tabOrder: "column",
    });
    expect(await tabs(column.blob, 0)).toBe("/C");

    const kept = await applyFieldEdits(column.blob, {
      add: [def("text", "u", { y: 80 })],
    });
    expect(await tabs(kept.blob, 0)).toBe("/C");
  });
});

describe("readFieldStyles", () => {
  it("reads back what the writer stored", async () => {
    const { readFieldStyles } =
      await import("@editor/services/pdfForms/fieldStyles");
    const result = await applyFieldEdits(await blankPdf(), {
      add: [
        def("text", "styled", {
          textColor: "#ff0000",
          fillColor: "#ffff00",
          borderColor: "#0000ff",
          borderWidth: 2,
          textAlign: "right",
        }),
        def("checkbox", "plain", { y: 80 }),
      ],
    });
    const styles = await readFieldStyles(result.blob);
    expect(styles.styled).toEqual({
      textColor: "#ff0000",
      fillColor: "#ffff00",
      borderColor: "#0000ff",
      borderWidth: 2,
      textAlign: "right",
    });
    expect(styles.plain.fillColor).toBe("#ffffff");
    expect(styles.plain.borderWidth).toBe(1);
  });

  it("converts gray and CMYK colours and ignores oversized files", async () => {
    const {
      textColorFromDefaultAppearance,
      readFieldStyles,
      STYLE_READ_MAX_BYTES,
    } = await import("@editor/services/pdfForms/fieldStyles");
    expect(textColorFromDefaultAppearance("/Helv 12 Tf 0.5 g")).toBe("#808080");
    expect(textColorFromDefaultAppearance("/Helv 0 Tf 0 0 0 1 k")).toBe(
      "#000000",
    );
    expect(textColorFromDefaultAppearance("/Helv 0 Tf")).toBeUndefined();
    const big = { size: STYLE_READ_MAX_BYTES + 1 } as Blob;
    expect(await readFieldStyles(big)).toEqual({});
  });
});
