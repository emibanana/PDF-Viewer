/**
 * The only writer of AcroForm structure: adds, modifies and deletes form fields with pdf-lib.
 * PDFium stays the reader (PdfiumFormProvider); it never edits field definitions.
 *
 * Coordinates in the definitions are CropBox-relative, lower-left-origin, unrotated PDF
 * points. Each edit is applied on its own: one the document cannot take is reported in
 * `skipped` and the rest still apply. No script or SubmitForm action is ever written.
 */
import type {
  PDFDict,
  PDFDocument,
  PDFField,
  PDFFont,
  PDFPage,
  PDFRadioGroup,
  PDFWidgetAnnotation,
} from "@cantoo/pdf-lib";
import { BASE_PATH } from "@editor/constants/app";
import { radioOptionRects } from "@editor/tools/formFill/formCoordinateUtils";
import { decodeMultiValue } from "@editor/tools/formFill/formValues";
import {
  parseButtonActionSpec,
  type ParsedButtonAction,
} from "@editor/services/pdfForms/buttonAction";
import type {
  CreatableFieldType,
  FieldEditBatch,
  FieldEditResult,
  ModifyFieldDefinition,
  NewFieldDefinition,
  SkippedFieldEdit,
} from "@editor/tools/formFill/types";

type PdfLib = typeof import("@cantoo/pdf-lib");

const UNICODE_FONT_URL = `${BASE_PATH}/fonts/NotoSans-Regular.ttf`;

/** Skipped edits listed individually; the rest are only counted. */
export const SKIPPED_EDITS_LISTED = 20;

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Ctx {
  lib: PdfLib;
  doc: PDFDocument;
  font: PDFFont;
}

const isOff = (value: string | undefined) =>
  value == null || value === "" || value === "Off";

function pageAt(ctx: Ctx, pageIndex: number): PDFPage {
  const count = ctx.doc.getPageCount();
  if (!Number.isInteger(pageIndex) || pageIndex < 0 || pageIndex >= count) {
    throw new Error(`Page ${pageIndex + 1} does not exist`);
  }
  return ctx.doc.getPage(pageIndex);
}

/** Editor coordinates (CropBox-relative) to the page's own user space. */
function toPageSpace(page: PDFPage, rect: Rect): Rect {
  const crop = page.getCropBox();
  return { ...rect, x: rect.x + crop.x, y: rect.y + crop.y };
}

function fromPageSpace(page: PDFPage, rect: Rect): Rect {
  const crop = page.getCropBox();
  return { ...rect, x: rect.x - crop.x, y: rect.y - crop.y };
}

function assertEncodable(ctx: Ctx, texts: Array<string | undefined>): void {
  const supported = new Set(ctx.font.getCharacterSet());
  for (const text of texts) {
    for (const ch of text ?? "") {
      if (!supported.has(ch.codePointAt(0)!)) {
        throw new Error(
          `The character "${ch}" cannot be drawn in the field's font`,
        );
      }
    }
  }
}

/** Fields whose /DA carries a font size: text, dropdown and list box. */
function hasFontSize(
  ctx: Ctx,
  field: PDFField,
): field is PDFField & { setFontSize(size: number): void } {
  const { PDFTextField, PDFDropdown, PDFOptionList } = ctx.lib;
  return (
    field instanceof PDFTextField ||
    field instanceof PDFDropdown ||
    field instanceof PDFOptionList
  );
}

function alignmentOf(ctx: Ctx, align: "left" | "center" | "right") {
  const { TextAlignment } = ctx.lib;
  return {
    left: TextAlignment.Left,
    center: TextAlignment.Center,
    right: TextAlignment.Right,
  }[align];
}

/** Replaces the colour operator in the field's /DA, keeping its font and size. */
function setTextColor(ctx: Ctx, field: PDFField, hex: string) {
  const [r, g, b] = parseHexColor(hex);
  const acro = field.acroField;
  const da = acro.getDefaultAppearance() ?? "";
  const withoutColour = da
    .replace(/(?:[\d.]+\s+){1,4}(?:g|rg|k)(?![A-Za-z])/g, "")
    .trim();
  acro.setDefaultAppearance(`${withoutColour} ${r} ${g} ${b} rg`.trim());
  void ctx;
}

function restyleWidgets(
  field: PDFField,
  patch: ModifyFieldDefinition,
  ctx: Ctx,
) {
  const { fillColor, borderColor, borderWidth } = patch;
  if (
    fillColor === undefined &&
    borderColor === undefined &&
    borderWidth === undefined
  ) {
    return;
  }
  const border = borderWidth === undefined ? undefined : borderWidthOf(patch);
  for (const widget of field.acroField.getWidgets()) {
    const mk = widget.getOrCreateAppearanceCharacteristics();
    if (fillColor !== undefined) {
      mk.setBackgroundColor(fillColor === "" ? [] : parseHexColor(fillColor));
    }
    if (borderColor !== undefined) {
      mk.setBorderColor(borderColor === "" ? [] : parseHexColor(borderColor));
    }
    if (border !== undefined) widget.getOrCreateBorderStyle().setWidth(border);
  }
  void ctx;
}

function setTooltip(ctx: Ctx, field: PDFField, tooltip: string | undefined) {
  const { PDFName, PDFHexString } = ctx.lib;
  const dict = field.acroField.dict;
  if (tooltip) dict.set(PDFName.of("TU"), PDFHexString.fromText(tooltip));
  else dict.delete(PDFName.of("TU"));
}

function setWidgetAction(
  ctx: Ctx,
  widgets: PDFWidgetAnnotation[],
  action: ParsedButtonAction,
) {
  const { PDFName, PDFString } = ctx.lib;
  for (const widget of widgets) {
    const key = PDFName.of("A");
    switch (action.kind) {
      case "none":
        widget.dict.delete(key);
        break;
      case "reset":
        widget.dict.set(
          key,
          ctx.doc.context.obj({ S: PDFName.of("ResetForm") }),
        );
        break;
      case "print":
        widget.dict.set(
          key,
          ctx.doc.context.obj({
            S: PDFName.of("Named"),
            N: PDFName.of("Print"),
          }),
        );
        break;
      case "uri":
        widget.dict.set(
          key,
          ctx.doc.context.obj({
            S: PDFName.of("URI"),
            URI: PDFString.of(action.url),
          }),
        );
        break;
    }
  }
}

const BORDER_WIDTH = 1;
const DEFAULT_BORDER_COLOR = "#737373";

/** "#rrggbb" as 0-1 components. */
function parseHexColor(hex: string): [number, number, number] {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!match) throw new Error(`"${hex}" is not a #rrggbb colour`);
  const n = parseInt(match[1], 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function borderWidthOf(def: { borderWidth?: number }): number {
  const width = def.borderWidth ?? BORDER_WIDTH;
  if (!Number.isFinite(width) || width < 0 || width > 10) {
    throw new Error("The border width must be between 0 and 10 points");
  }
  return width;
}

/**
 * pdf-lib grows a widget by its border width on every side; inset the request so the
 * stored rectangle is exactly the one asked for and repeated edits do not drift.
 */
function inset(rect: Rect, borderWidth: number): Rect {
  const half = borderWidth / 2;
  return {
    x: rect.x + half,
    y: rect.y + half,
    width: Math.max(1, rect.width - borderWidth),
    height: Math.max(1, rect.height - borderWidth),
  };
}

type Appearance = Pick<
  NewFieldDefinition,
  "textColor" | "fillColor" | "borderColor" | "borderWidth" | "fontSize"
>;

/** The page's /Rotate as 0, 90, 180 or 270, whatever way the file wrote it. */
function pageRotation(page: PDFPage): number {
  return (((Math.round(page.getRotation().angle / 90) * 90) % 360) + 360) % 360;
}

/**
 * Widgets on a rotated page get /MK /R equal to the page rotation, so their text and marks
 * are drawn upright for the reader instead of turning with the page.
 */
function widgetStyle(
  ctx: Ctx,
  rect: Rect,
  appearance: Appearance,
  page: PDFPage,
) {
  const { rgb, degrees } = ctx.lib;
  const colour = (hex: string) => rgb(...parseHexColor(hex));
  const borderWidth = borderWidthOf(appearance);
  return {
    rotate: degrees(pageRotation(page)),
    ...inset(rect, borderWidth),
    font: ctx.font,
    borderColor: colour(appearance.borderColor || DEFAULT_BORDER_COLOR),
    borderWidth,
    ...(appearance.fillColor
      ? { backgroundColor: colour(appearance.fillColor) }
      : {}),
    ...(appearance.textColor
      ? { textColor: colour(appearance.textColor) }
      : {}),
    ...(appearance.fontSize === undefined
      ? {}
      : { fontSize: appearance.fontSize }),
  };
}

/** An empty signature field with a visible placeholder; pdf-lib has no API for one. */
function addSignatureField(ctx: Ctx, def: NewFieldDefinition, page: PDFPage) {
  const { PDFName, PDFHexString } = ctx.lib;
  const context = ctx.doc.context;
  const form = ctx.doc.getForm();
  if (form.getFieldMaybe(def.name)) {
    throw new Error("A field with that name already exists");
  }
  const rect = toPageSpace(page, def);
  const w = rect.width;
  const h = rect.height;
  const appearance = context.stream(
    `q 0.93 0.96 1 rg 0 0 ${w} ${h} re f 0.2 0.4 0.8 RG 1 w 0.5 0.5 ${w - 1} ${h - 1} re S Q`,
    {
      Type: "XObject",
      Subtype: "Form",
      BBox: [0, 0, w, h],
    },
  );
  const widget = context.obj({
    Type: "Annot",
    Subtype: "Widget",
    FT: "Sig",
    T: PDFHexString.fromText(def.name),
    Rect: [rect.x, rect.y, rect.x + w, rect.y + h],
    F: 4,
    P: page.ref,
    AP: { N: context.register(appearance) },
  });
  if (def.tooltip) {
    widget.set(PDFName.of("TU"), PDFHexString.fromText(def.tooltip));
  }
  const rotation = pageRotation(page);
  if (rotation !== 0)
    widget.set(PDFName.of("MK"), context.obj({ R: rotation }));
  const ref = context.register(widget);
  page.node.addAnnot(ref);
  form.acroForm.addField(ref);
}

function addField(ctx: Ctx, def: NewFieldDefinition): void {
  const form = ctx.doc.getForm();
  const page = pageAt(ctx, def.pageIndex);
  const options = def.options ?? [];
  assertEncodable(ctx, [
    def.defaultValue,
    def.tooltip,
    ...options,
    def.type === "button" ? (def.label ?? def.name) : undefined,
  ]);
  if (def.width <= 0 || def.height <= 0) {
    throw new Error("The field has no size");
  }
  const rect = toPageSpace(page, def);
  const style = widgetStyle(ctx, rect, def, page);
  const action =
    def.type === "button"
      ? parseButtonActionSpec(def.buttonAction ?? "")
      : { kind: "none" as const };

  let field: PDFField;
  switch (def.type) {
    case "text": {
      const text = form.createTextField(def.name);
      if (def.multiline) text.enableMultiline();
      if (def.maxLength && def.maxLength > 0) {
        text.setMaxLength(def.maxLength);
        text.enableCombing();
      }
      if (def.defaultValue) text.setText(def.defaultValue);
      if (def.textAlign) text.setAlignment(alignmentOf(ctx, def.textAlign));
      text.addToPage(page, style);
      field = text;
      break;
    }
    case "checkbox": {
      const box = form.createCheckBox(def.name);
      box.addToPage(page, style);
      if (!isOff(def.defaultValue)) box.check();
      field = box;
      break;
    }
    case "combobox": {
      const dropdown = form.createDropdown(def.name);
      dropdown.setOptions(options);
      if (def.defaultValue && options.includes(def.defaultValue)) {
        dropdown.select(def.defaultValue);
      }
      dropdown.addToPage(page, style);
      field = dropdown;
      break;
    }
    case "listbox": {
      const list = form.createOptionList(def.name);
      list.setOptions(options);
      if (def.multiSelect) list.enableMultiselect();
      const chosen = decodeMultiValue(def.defaultValue ?? "").filter((v) =>
        options.includes(v),
      );
      if (chosen.length > 0) list.select(chosen);
      list.addToPage(page, style);
      field = list;
      break;
    }
    case "radio": {
      if (options.length === 0) {
        throw new Error("A radio group needs at least one option");
      }
      const group = form.createRadioGroup(def.name);
      const layout = radioOptionRects(
        def,
        options.length,
        def.optionGap,
        def.optionSize,
      );
      options.forEach((option, i) => {
        group.addOptionToPage(option, page, {
          ...style,
          ...inset(
            {
              x: rect.x,
              y: rect.y + def.height - layout[i].top - layout[i].size,
              width: layout[i].size,
              height: layout[i].size,
            },
            style.borderWidth,
          ),
        });
      });
      if (def.defaultValue && options.includes(def.defaultValue)) {
        group.select(def.defaultValue);
      }
      field = group;
      break;
    }
    case "button": {
      const button = form.createButton(def.name);
      button.addToPage(def.label || def.name, page, style);
      setWidgetAction(ctx, button.acroField.getWidgets(), action);
      field = button;
      break;
    }
    case "signature":
      addSignatureField(ctx, def, page);
      return;
  }

  if (def.required) field.enableRequired();
  if (def.readOnly) field.enableReadOnly();
  setTooltip(ctx, field, def.tooltip);
  if (def.fontSize !== undefined && hasFontSize(ctx, field)) {
    field.setFontSize(def.fontSize);
  }
  field.defaultUpdateAppearances(ctx.font);
}

/** Which page a widget sits on, by its entry in each page's /Annots. */
function pageIndexOfWidget(ctx: Ctx, widget: PDFWidgetAnnotation): number {
  const ref = ctx.doc.context.getObjectRef(widget.dict);
  if (!ref) return -1;
  return ctx.doc.getPages().findIndex((page) =>
    page.node
      .Annots()
      ?.asArray()
      .some((entry) => entry === ref),
  );
}

function fieldType(ctx: Ctx, field: PDFField): CreatableFieldType {
  const {
    PDFTextField,
    PDFCheckBox,
    PDFDropdown,
    PDFOptionList,
    PDFRadioGroup,
  } = ctx.lib;
  if (field instanceof PDFTextField) return "text";
  if (field instanceof PDFCheckBox) return "checkbox";
  if (field instanceof PDFDropdown) return "combobox";
  if (field instanceof PDFOptionList) return "listbox";
  if (field instanceof PDFRadioGroup) return "radio";
  if (field instanceof ctx.lib.PDFButton) return "button";
  return "signature";
}

const SIMPLE_TYPES: CreatableFieldType[] = [
  "text",
  "checkbox",
  "combobox",
  "listbox",
];

function currentOptions(ctx: Ctx, field: PDFField): string[] {
  const { PDFDropdown, PDFOptionList } = ctx.lib;
  if (field instanceof PDFDropdown || field instanceof PDFOptionList) {
    return field.getOptions();
  }
  return [];
}

/** Replaces a field with one of another type or on another page, keeping what carries over. */
function recreate(ctx: Ctx, field: PDFField, patch: ModifyFieldDefinition) {
  const type = fieldType(ctx, field);
  const widgets = field.acroField.getWidgets();
  if (widgets.length !== 1 || !SIMPLE_TYPES.includes(type)) {
    throw new Error(
      "Only a single text, checkbox or choice field can be moved this way",
    );
  }
  const target = patch.type ?? type;
  if (!SIMPLE_TYPES.includes(target)) {
    throw new Error("A field can only change to text, checkbox or choice");
  }
  const widget = widgets[0];
  const oldPageIndex = pageIndexOfWidget(ctx, widget);
  if (oldPageIndex < 0) throw new Error("The field's page could not be found");
  const oldPage = ctx.doc.getPage(oldPageIndex);
  const box = fromPageSpace(oldPage, widget.getRectangle());
  const name = patch.name ?? field.getName();
  const options = patch.options ?? currentOptions(ctx, field);

  const def: NewFieldDefinition = {
    name,
    type: target,
    pageIndex: patch.pageIndex ?? oldPageIndex,
    x: patch.x ?? box.x,
    y: patch.y ?? box.y,
    width: patch.width ?? box.width,
    height: patch.height ?? box.height,
    required: patch.required ?? field.isRequired(),
    readOnly: patch.readOnly ?? field.isReadOnly(),
    tooltip: patch.tooltip,
    fontSize: patch.fontSize,
    multiSelect: patch.multiSelect,
    multiline: patch.multiline,
    maxLength: patch.maxLength,
    options:
      target === "combobox" || target === "listbox" ? options : undefined,
    defaultValue: patch.defaultValue,
  };
  assertEncodable(ctx, [def.tooltip, ...(def.options ?? []), def.defaultValue]);
  ctx.doc.getForm().removeField(field);
  addField(ctx, def);
}

function moveWidgets(
  ctx: Ctx,
  field: PDFField,
  patch: ModifyFieldDefinition,
): void {
  const widgets = field.acroField.getWidgets();
  const first = widgets[0];
  if (!first) return;
  const pageIndex = pageIndexOfWidget(ctx, first);
  const page = ctx.doc.getPage(pageIndex < 0 ? 0 : pageIndex);
  const before = fromPageSpace(page, first.getRectangle());
  const next: Rect = {
    x: patch.x ?? before.x,
    y: patch.y ?? before.y,
    width: patch.width ?? before.width,
    height: patch.height ?? before.height,
  };
  const dx = next.x - before.x;
  const dy = next.y - before.y;
  widgets.forEach((widget, i) => {
    const r = widget.getRectangle();
    widget.setRectangle(
      i === 0
        ? { x: r.x + dx, y: r.y + dy, width: next.width, height: next.height }
        : { x: r.x + dx, y: r.y + dy, width: r.width, height: r.height },
    );
  });
}

function modifyField(ctx: Ctx, patch: ModifyFieldDefinition): void {
  const form = ctx.doc.getForm();
  const field = form.getFieldMaybe(patch.targetName);
  if (!field) throw new Error("No field with that name exists");
  const {
    PDFTextField,
    PDFCheckBox,
    PDFDropdown,
    PDFOptionList,
    PDFRadioGroup,
  } = ctx.lib;

  const type = fieldType(ctx, field);
  const retype = patch.type !== undefined && patch.type !== type;
  const firstWidget = field.acroField.getWidgets()[0];
  const currentPage = firstWidget ? pageIndexOfWidget(ctx, firstWidget) : -1;
  const changePage =
    patch.pageIndex !== undefined &&
    currentPage >= 0 &&
    patch.pageIndex !== currentPage;
  if (retype || changePage) {
    recreate(ctx, field, patch);
    return;
  }

  assertEncodable(ctx, [
    patch.tooltip,
    patch.defaultValue,
    ...(patch.options ?? []),
  ]);
  const action =
    patch.buttonAction !== undefined
      ? parseButtonActionSpec(patch.buttonAction)
      : undefined;

  if (patch.name !== undefined && patch.name !== field.getName()) {
    const oldName = field.getName();
    const prefix = oldName.slice(0, oldName.lastIndexOf(".") + 1);
    const rest = patch.name.slice(prefix.length);
    if (!patch.name.startsWith(prefix) || rest === "" || rest.includes(".")) {
      throw new Error("A field can only be renamed within its own group");
    }
    if (form.getFieldMaybe(patch.name)) {
      throw new Error("A field with that name already exists");
    }
    field.acroField.setPartialName(rest);
  }

  if (
    patch.x !== undefined ||
    patch.y !== undefined ||
    patch.width !== undefined ||
    patch.height !== undefined
  ) {
    moveWidgets(ctx, field, patch);
  }

  if (patch.required !== undefined) {
    if (patch.required) field.enableRequired();
    else field.disableRequired();
  }
  if (patch.readOnly !== undefined) {
    if (patch.readOnly) field.enableReadOnly();
    else field.disableReadOnly();
  }
  if (patch.tooltip !== undefined) setTooltip(ctx, field, patch.tooltip);
  restyleWidgets(field, patch, ctx);
  if (
    patch.textColor !== undefined &&
    type !== "checkbox" &&
    type !== "radio"
  ) {
    setTextColor(ctx, field, patch.textColor);
  }

  if (field instanceof PDFTextField) {
    if (patch.textAlign !== undefined) {
      field.setAlignment(alignmentOf(ctx, patch.textAlign));
    }
    if (patch.multiline !== undefined) {
      if (patch.multiline) field.enableMultiline();
      else field.disableMultiline();
    }
    if (patch.maxLength !== undefined) {
      const limit =
        patch.maxLength && patch.maxLength > 0 ? patch.maxLength : undefined;
      field.setMaxLength(limit);
      if (limit) field.enableCombing();
      else field.disableCombing();
    }
    if (patch.fontSize !== undefined) field.setFontSize(patch.fontSize);
    if (patch.defaultValue !== undefined) {
      field.setText(patch.defaultValue || undefined);
    }
  } else if (field instanceof PDFCheckBox) {
    if (patch.defaultValue !== undefined) {
      if (isOff(patch.defaultValue)) field.uncheck();
      else field.check();
    }
  } else if (field instanceof PDFDropdown || field instanceof PDFOptionList) {
    if (patch.options !== undefined) field.setOptions(patch.options);
    if (patch.fontSize !== undefined) field.setFontSize(patch.fontSize);
    if (field instanceof PDFOptionList && patch.multiSelect !== undefined) {
      if (patch.multiSelect) field.enableMultiselect();
      else field.disableMultiselect();
    }
    if (patch.defaultValue !== undefined) {
      const options = field.getOptions();
      const chosen = decodeMultiValue(patch.defaultValue).filter((v) =>
        options.includes(v),
      );
      if (chosen.length === 0) field.clear();
      else field.select(field instanceof PDFDropdown ? chosen[0] : chosen);
    }
  } else if (field instanceof PDFRadioGroup) {
    if (patch.defaultValue !== undefined) {
      if (isOff(patch.defaultValue)) field.clear();
      else field.select(patch.defaultValue);
    }
    if (patch.optionGap !== undefined || patch.optionSize !== undefined) {
      relayoutRadio(ctx, field, patch);
    }
  } else if (action) {
    setWidgetAction(ctx, field.acroField.getWidgets(), action);
  }

  if (patch.label !== undefined && type === "button") {
    setButtonCaption(ctx, field, patch.label);
  }
  field.defaultUpdateAppearances(ctx.font);
}

function setButtonCaption(ctx: Ctx, field: PDFField, label: string) {
  assertEncodable(ctx, [label]);
  const { PDFName, PDFHexString, PDFDict } = ctx.lib;
  for (const widget of field.acroField.getWidgets()) {
    let mk = widget.dict.lookup(PDFName.of("MK"));
    if (!(mk instanceof PDFDict)) {
      mk = ctx.doc.context.obj({});
      widget.dict.set(PDFName.of("MK"), mk);
    }
    (mk as PDFDict).set(PDFName.of("CA"), PDFHexString.fromText(label));
  }
}

/** Re-spaces a radio group's widgets from the first widget's top-left corner. */
function relayoutRadio(
  ctx: Ctx,
  field: PDFRadioGroup,
  patch: ModifyFieldDefinition,
) {
  const widgets = field.acroField.getWidgets();
  if (widgets.length === 0) return;
  const rects = widgets.map((w) => w.getRectangle());
  const left = Math.min(...rects.map((r) => r.x));
  const top = Math.max(...rects.map((r) => r.y + r.height));
  const bottom = Math.min(...rects.map((r) => r.y));
  const box = {
    width: Math.max(...rects.map((r) => r.width)),
    height: top - bottom,
  };
  const layout = radioOptionRects(
    box,
    widgets.length,
    patch.optionGap,
    patch.optionSize,
  );
  widgets.forEach((widget, i) => {
    widget.setRectangle({
      x: left,
      y: top - layout[i].top - layout[i].size,
      width: layout[i].size,
      height: layout[i].size,
    });
  });
  void ctx;
}

function deleteField(ctx: Ctx, name: string): void {
  const form = ctx.doc.getForm();
  const field = form.getFieldMaybe(name);
  if (!field) throw new Error("No field with that name exists");
  form.removeField(field);
}

function batchTexts(batch: FieldEditBatch): string[] {
  const texts: string[] = [];
  for (const def of [...(batch.add ?? []), ...(batch.modify ?? [])]) {
    texts.push(def.tooltip ?? "", def.defaultValue ?? "", def.label ?? "");
    texts.push(...(def.options ?? []));
  }
  return texts;
}

async function fetchUnicodeFont(): Promise<Uint8Array | null> {
  try {
    const res = await fetch(UNICODE_FONT_URL);
    return res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
  } catch {
    return null;
  }
}

/**
 * Helvetica unless some text in the batch needs more than it has; then the bundled Noto Sans,
 * embedded whole (not subset) so a later edit can still draw new characters. Falls back to
 * Helvetica when the font cannot be loaded, and characters it still lacks are skipped per edit.
 */
async function chooseFieldFont(
  lib: PdfLib,
  doc: PDFDocument,
  batch: FieldEditBatch,
  loadUnicodeFont: () => Promise<Uint8Array | null>,
): Promise<PDFFont> {
  const helvetica = await doc.embedFont(lib.StandardFonts.Helvetica);
  const covered = new Set(helvetica.getCharacterSet());
  const needsMore = batchTexts(batch).some((text) =>
    [...text].some((ch) => !covered.has(ch.codePointAt(0)!)),
  );
  if (!needsMore) return helvetica;
  const bytes = await loadUnicodeFont();
  if (!bytes) return helvetica;
  const fontkit = (await import("@pdf-lib/fontkit")).default;
  doc.registerFontkit(fontkit);
  return doc.embedFont(bytes, { subset: false });
}

const TAB_ORDER_KEYS = { row: "R", column: "C", structure: "S" } as const;

/**
 * Sets /Tabs on each page that received a field. Without it readers fall back to an
 * unspecified order; an existing value is kept unless the batch names one.
 */
function setTabOrder(
  ctx: Ctx,
  pageIndexes: Set<number>,
  requested: FieldEditBatch["tabOrder"],
) {
  const { PDFName } = ctx.lib;
  const key = PDFName.of("Tabs");
  for (const index of pageIndexes) {
    const page = ctx.doc.getPage(index);
    if (!requested && page.node.get(key)) continue;
    page.node.set(key, PDFName.of(TAB_ORDER_KEYS[requested ?? "row"]));
  }
}

/**
 * Applies a batch in the order delete, modify, add, so a deleted name can be reused by an
 * addition and a rename cannot collide with a field that is going away.
 */
export async function applyFieldEdits(
  file: File | Blob,
  batch: FieldEditBatch,
  loadUnicodeFont: () => Promise<Uint8Array | null> = fetchUnicodeFont,
): Promise<FieldEditResult> {
  const lib = await import("@cantoo/pdf-lib");
  const doc = await lib.PDFDocument.load(await file.arrayBuffer(), {
    ignoreEncryption: true,
    updateMetadata: false,
  });
  const ctx: Ctx = {
    lib,
    doc,
    font: await chooseFieldFont(lib, doc, batch, loadUnicodeFont),
  };

  const skipped: SkippedFieldEdit[] = [];
  let skippedTotal = 0;
  const attempt = (
    operation: SkippedFieldEdit["operation"],
    target: string,
    run: () => void,
  ) => {
    try {
      run();
    } catch (error) {
      skippedTotal++;
      if (skipped.length < SKIPPED_EDITS_LISTED) {
        skipped.push({
          operation,
          target,
          reason: error instanceof Error ? error.message : String(error),
        });
      }
    }
  };

  for (const name of batch.delete ?? []) {
    attempt("delete", name, () => deleteField(ctx, name));
  }
  for (const patch of batch.modify ?? []) {
    attempt("modify", patch.targetName, () => modifyField(ctx, patch));
  }
  const pagesWithNewFields = new Set<number>();
  for (const def of batch.add ?? []) {
    attempt("add", def.name, () => {
      addField(ctx, def);
      pagesWithNewFields.add(def.pageIndex);
    });
  }
  setTabOrder(ctx, pagesWithNewFields, batch.tabOrder);

  const bytes = await doc.save({ useObjectStreams: false });
  return {
    blob: new Blob([new Uint8Array(bytes)], { type: "application/pdf" }),
    skipped,
    skippedTotal,
  };
}
