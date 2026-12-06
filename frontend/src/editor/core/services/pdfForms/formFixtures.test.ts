// @vitest-environment node
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { PDFDocument } from "@cantoo/pdf-lib";
import { applyFieldEdits } from "@editor/services/pdfForms/fieldEdits";
import type { NewFieldDefinition } from "@editor/tools/formFill/types";

/**
 * Hand-testing PDFs for the Form Editor, kept in test-fixtures/form-editor/ so Prepare and Fill
 * can be re-checked in the app after every change. `blank.pdf` is empty (draw fields on it);
 * the other two carry one field of each type. Regenerate with
 * `GENERATE_FORM_FIXTURES=1 npx vitest run formFixtures`; the tests below check the committed
 * files still hold the fields they are meant to.
 */
const DIR = resolve(__dirname, "../../tests/test-fixtures/form-editor");
const ALL_TYPES = "all-field-types.pdf";
const ROTATED = "all-field-types-rotated90.pdf";
const BLANK = "blank.pdf";

const notoSans = async () =>
  new Uint8Array(readFileSync("public/fonts/NotoSans-Regular.ttf"));

const field = (
  type: NewFieldDefinition["type"],
  name: string,
  x: number,
  y: number,
  width: number,
  height: number,
  extra: Partial<NewFieldDefinition> = {},
): NewFieldDefinition => ({
  type,
  name,
  pageIndex: 0,
  x,
  y,
  width,
  height,
  ...extra,
});

const ALL_FIELDS: NewFieldDefinition[] = [
  field("text", "text", 30, 440, 160, 24, { defaultValue: "Привет мир" }),
  field("checkbox", "checkbox", 210, 440, 24, 24, { defaultValue: "Yes" }),
  field("combobox", "dropdown", 30, 380, 160, 24, {
    options: ["Red", "Green", "Blue"],
    defaultValue: "Green",
  }),
  field("listbox", "listbox", 30, 290, 160, 70, {
    options: ["One", "Two", "Three", "Four"],
    multiSelect: true,
    defaultValue: "Two",
  }),
  field("radio", "radio", 220, 290, 24, 70, { options: ["Yes", "No"] }),
  field("button", "reset", 30, 230, 90, 28, {
    label: "Reset",
    buttonAction: "reset",
  }),
  field("signature", "signature", 30, 150, 200, 50),
];

async function blankPage(rotation = 0): Promise<Blob> {
  const doc = await PDFDocument.create();
  doc
    .addPage([400, 500])
    .setRotation({ type: "degrees", angle: rotation } as never);
  return new Blob([
    new Uint8Array(await doc.save({ useObjectStreams: false })),
  ]);
}

async function build(rotation: number): Promise<Uint8Array> {
  const { blob, skippedTotal } = await applyFieldEdits(
    await blankPage(rotation),
    { add: ALL_FIELDS },
    notoSans,
  );
  expect(skippedTotal).toBe(0);
  return new Uint8Array(await blob.arrayBuffer());
}

if (process.env.GENERATE_FORM_FIXTURES) {
  it("writes the form-editor fixtures", async () => {
    mkdirSync(DIR, { recursive: true });
    writeFileSync(
      resolve(DIR, BLANK),
      new Uint8Array(await (await blankPage()).arrayBuffer()),
    );
    writeFileSync(resolve(DIR, ALL_TYPES), await build(0));
    writeFileSync(resolve(DIR, ROTATED), await build(90));
    expect(dirname(resolve(DIR, BLANK))).toBe(DIR);
  });
}

describe("form-editor fixtures", () => {
  it.each([
    [ALL_TYPES, 0],
    [ROTATED, 90],
  ])("%s has one field of each type", async (name, rotation) => {
    const doc = await PDFDocument.load(readFileSync(resolve(DIR, name)));
    const form = doc.getForm();
    expect(
      form
        .getFields()
        .map((f) => f.getName())
        .sort(),
    ).toEqual(ALL_FIELDS.map((f) => f.name).sort());
    expect(form.getTextField("text").getText()).toBe("Привет мир");
    expect(form.getCheckBox("checkbox").isChecked()).toBe(true);
    expect(form.getDropdown("dropdown").getSelected()).toEqual(["Green"]);
    expect(form.getOptionList("listbox").getSelected()).toEqual(["Two"]);
    expect(doc.getPage(0).getRotation().angle).toBe(rotation);
  });

  it("blank.pdf has a page and no fields", async () => {
    const doc = await PDFDocument.load(readFileSync(resolve(DIR, BLANK)));
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getForm().getFields()).toHaveLength(0);
  });
});
