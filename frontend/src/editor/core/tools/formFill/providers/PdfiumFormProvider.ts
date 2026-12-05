/**
 * Reads form fields with PDFium (WASM) and fills them through PDFium's form-fill
 * environment. pdf-lib is used read-only for what PDFium does not expose: the /Opt
 * export/display pairs of choice fields and push-button captions and actions.
 *
 * Widget rectangles come from PDFium in PDF user space (lower-left origin) and are
 * converted to CSS space (top-left origin, relative to the CropBox) by extractFormFields.
 */
import { PDF_FORM_FIELD_TYPE } from "@editor/services/pdfiumService";
import { getDocumentBytes } from "@editor/services/documentBytesCache";
import { documentHasFormFields } from "@editor/services/documentFormProbe";
import { runPdfiumScan } from "@editor/services/pdfiumScanQueue";
import { FPDF_ANNOT_WIDGET, FLAT_PRINT } from "@editor/utils/pdfiumBitmapUtils";
import type {
  FormField,
  FormFieldType,
  WidgetCoordinates,
  ButtonAction,
} from "@editor/tools/formFill/types";
import type { IFormDataProvider } from "@editor/tools/formFill/providers/types";
import { buttonActionToSpec } from "@editor/services/pdfForms/buttonAction";
import {
  decodeMultiValue,
  encodeMultiValue,
  resolveRadioValues,
} from "@editor/tools/formFill/formValues";
import type { PDFDict } from "@cantoo/pdf-lib";

interface PDFAcroField {
  dict: PDFDict;
  getWidgets?: () => Array<{ dict: PDFDict }>;
}
interface PDFFieldInternal {
  acroField?: PDFAcroField;
}
import {
  closeDocAndFreeBuffer,
  extractFormFields,
  getPdfiumModule,
  openRawDocumentSafe,
  readUtf16,
  saveRawDocument,
  type PdfiumFormField,
} from "@editor/services/pdfiumService";

/**
 * Map PDFium form field type enum to our FormFieldType string.
 */
function mapFieldType(t: PDF_FORM_FIELD_TYPE): FormFieldType {
  switch (t) {
    case PDF_FORM_FIELD_TYPE.TEXTFIELD:
      return "text";
    case PDF_FORM_FIELD_TYPE.CHECKBOX:
      return "checkbox";
    case PDF_FORM_FIELD_TYPE.COMBOBOX:
      return "combobox";
    case PDF_FORM_FIELD_TYPE.RADIOBUTTON:
      return "radio";
    case PDF_FORM_FIELD_TYPE.LISTBOX:
      return "listbox";
    case PDF_FORM_FIELD_TYPE.PUSHBUTTON:
      return "button";
    case PDF_FORM_FIELD_TYPE.SIGNATURE:
      return "signature";
    default:
      return "text";
  }
}

const FF_MULTILINE = 0x1000; // text, bit 13
const FF_PASSWORD = 0x2000; // text, bit 14
const FF_EDIT = 0x40000; // combo, bit 19
const FF_MULTISELECT = 0x200000; // list box, bit 22
const FF_COMB = 0x1000000; // text, bit 25

/**
 * Convert a PdfiumFormField (from pdfiumService) to the UI FormField shape.
 * @param optInfo      When provided, overrides options/displayOptions for combo/listbox fields.
 * @param buttonInfo   When provided, sets buttonLabel and buttonAction for push buttons.
 */
export function toFormField(
  f: PdfiumFormField,
  optInfo?: { exportValues: string[]; displayValues: string[] } | null,
  buttonInfo?: { label?: string; action?: ButtonAction } | null,
): FormField {
  const type = mapFieldType(f.type);
  const optionLabels = f.options.map((o) => o.label);

  const radioValues =
    type === "radio"
      ? resolveRadioValues(f.widgets.map((w) => w.exportValue))
      : [];

  const widgets: WidgetCoordinates[] = f.widgets.map((w, i) => ({
    pageIndex: w.pageIndex,
    x: w.x,
    y: w.y,
    width: w.width,
    height: w.height,
    exportValue: type === "radio" ? radioValues[i] : w.exportValue,
    fontSize: w.fontSize,
    cropBoxHeight: w.cropBoxHeight,
  }));

  // Export values when /Opt was readable, otherwise the labels PDFium reports.
  let options: string[] | null = optionLabels.length > 0 ? optionLabels : null;
  let displayOptions: string[] | null = null;
  if (optInfo && optInfo.exportValues.length > 0) {
    options = optInfo.exportValues;
    displayOptions = optInfo.displayValues;
  }

  const multiSelect = type === "listbox" && (f.flags & FF_MULTISELECT) !== 0;

  let value = f.value;
  if (type === "checkbox") {
    value = f.isChecked ? f.widgets[0]?.exportValue || "Yes" : "Off";
  } else if (type === "radio") {
    const checked = f.widgets.findIndex((w) => w.isChecked);
    value = checked >= 0 ? radioValues[checked] : "";
  } else if (multiSelect) {
    const source = options ?? [];
    value = encodeMultiValue(
      f.options.flatMap((o, i) =>
        o.isSelected && source[i] ? [source[i]] : [],
      ),
    );
  }

  return {
    name: f.name,
    label: f.name.split(".").pop() || f.name,
    type,
    value,
    options,
    displayOptions,
    required: f.isRequired,
    readOnly: f.isReadOnly,
    multiSelect,
    multiline: type === "text" && (f.flags & FF_MULTILINE) !== 0,
    password: type === "text" && (f.flags & FF_PASSWORD) !== 0,
    comb: type === "text" && (f.flags & FF_COMB) !== 0 && !!f.maxLength,
    editable: type === "combobox" && (f.flags & FF_EDIT) !== 0,
    maxLength: type === "text" ? (f.maxLength ?? null) : null,
    tooltip: f.tooltip ?? null,
    widgets,
    buttonLabel: buttonInfo?.label ?? null,
    buttonAction: buttonInfo?.action ?? null,
    buttonActionSpec: buttonActionToSpec(buttonInfo?.action),
  };
}

export class PdfiumFormProvider implements IFormDataProvider {
  readonly name = "pdfium";

  async fetchFields(file: File | Blob): Promise<FormField[]> {
    try {
      const arrayBuffer = await getDocumentBytes(file);
      if (!(await documentHasFormFields(arrayBuffer, file.size))) return [];
      const pdfiumFields = await runPdfiumScan(() =>
        extractFormFields(arrayBuffer),
      );

      // Enrich combo/listbox fields with export/display values from pdf-lib
      const optMap = await this.extractDisplayOptions(
        arrayBuffer,
        pdfiumFields,
      );

      // Enrich push buttons with label (/MK/CA) and action (/A) from pdf-lib
      const buttonInfoMap = await this.extractButtonInfo(
        arrayBuffer,
        pdfiumFields,
      );

      return pdfiumFields
        .filter((f) => f.widgets.length > 0)
        .map((f) =>
          toFormField(
            f,
            optMap.get(f.name) ?? null,
            buttonInfoMap.get(f.name) ?? null,
          ),
        );
    } catch (err) {
      console.warn("[PdfiumFormProvider] Failed to extract form fields:", err);
      return [];
    }
  }

  /**
   * Use pdf-lib to read /Opt arrays for combo/listbox fields.
   * Returns a map of fieldName → { exportValues, displayValues }.
   * PDFium only exposes display labels; pdf-lib can read the raw /Opt entries
   * to separate [export, display] pairs.
   */
  private async extractDisplayOptions(
    data: ArrayBuffer,
    fields: PdfiumFormField[],
  ): Promise<Map<string, { exportValues: string[]; displayValues: string[] }>> {
    const result = new Map<
      string,
      { exportValues: string[]; displayValues: string[] }
    >();
    const comboOrList = fields.filter(
      (f) =>
        f.type === PDF_FORM_FIELD_TYPE.COMBOBOX ||
        f.type === PDF_FORM_FIELD_TYPE.LISTBOX,
    );
    if (comboOrList.length === 0) return result;

    try {
      const {
        PDFDocument,
        PDFName,
        PDFArray,
        PDFString,
        PDFHexString,
        PDFDropdown,
        PDFOptionList,
      } = await import("@cantoo/pdf-lib");
      const doc = await PDFDocument.load(data, {
        ignoreEncryption: true,
        throwOnInvalidObject: false,
      });
      const form = doc.getForm();

      const decodeText = (obj: unknown): string => {
        if (obj instanceof PDFString || obj instanceof PDFHexString)
          return obj.decodeText();
        return String(obj ?? "");
      };

      for (const pf of comboOrList) {
        try {
          const field = form.getField(pf.name);
          if (
            !(field instanceof PDFDropdown) &&
            !(field instanceof PDFOptionList)
          )
            continue;

          const acroDict = (field as unknown as PDFFieldInternal).acroField!
            .dict;
          const optRaw = acroDict.lookup(PDFName.of("Opt"));
          if (!(optRaw instanceof PDFArray)) continue;

          const exportValues: string[] = [];
          const displayValues: string[] = [];
          let hasDifference = false;

          for (let i = 0; i < optRaw.size(); i++) {
            try {
              const entry = optRaw.lookup(i);
              if (entry instanceof PDFArray && entry.size() >= 2) {
                const exp = decodeText(entry.lookup(0));
                const disp = decodeText(entry.lookup(1));
                exportValues.push(exp);
                displayValues.push(disp);
                if (exp !== disp) hasDifference = true;
              } else {
                const val = decodeText(entry);
                exportValues.push(val);
                displayValues.push(val);
              }
            } catch {
              continue;
            }
          }

          if (exportValues.length > 0) {
            result.set(pf.name, {
              exportValues,
              displayValues: hasDifference ? displayValues : exportValues,
            });
          }
        } catch {
          // Skip individual field errors
        }
      }
    } catch (e) {
      console.warn(
        "[PdfiumFormProvider] Failed to extract display options:",
        e,
      );
    }

    return result;
  }

  /**
   * Use pdf-lib to extract push button labels (/MK/CA) and actions (/A) for each button field.
   * Returns a map of fieldName → { label?, action? }.
   */
  private async extractButtonInfo(
    data: ArrayBuffer,
    fields: PdfiumFormField[],
  ): Promise<Map<string, { label?: string; action?: ButtonAction }>> {
    const result = new Map<string, { label?: string; action?: ButtonAction }>();
    const buttons = fields.filter(
      (f) => f.type === PDF_FORM_FIELD_TYPE.PUSHBUTTON,
    );
    if (buttons.length === 0) return result;

    try {
      const { PDFDocument, PDFName, PDFString, PDFHexString, PDFDict } =
        await import("@cantoo/pdf-lib");

      const doc = await PDFDocument.load(data, {
        ignoreEncryption: true,
        throwOnInvalidObject: false,
      });
      const form = doc.getForm();

      const decodeText = (obj: unknown): string | null => {
        if (obj instanceof PDFString || obj instanceof PDFHexString)
          return obj.decodeText();
        // asString() keeps the name's leading slash; decodeText() does not.
        if (obj instanceof PDFName) return obj.decodeText();
        return null;
      };

      const parseActionDict = (aObj: unknown): ButtonAction | null => {
        if (!(aObj instanceof PDFDict)) return null;
        // @cantoo/pdf-lib ships without individual .d.ts files so instanceof can't narrow `unknown`
        const a = aObj;
        const sObj = a.lookup(PDFName.of("S"));
        if (!(sObj instanceof PDFName)) return null;
        const actionType = sObj.decodeText();

        // Only actions that need nothing from the document's own scripts are mapped.
        // JavaScript and SubmitForm are reported as unsupported and never run.
        switch (actionType) {
          case "Named": {
            const nObj = a.lookup(PDFName.of("N"));
            const name = nObj instanceof PDFName ? nObj.decodeText() : "";
            return { type: "named", namedAction: name };
          }
          case "ResetForm":
            return { type: "resetForm" };
          case "URI": {
            const uriObj = a.lookup(PDFName.of("URI"));
            return { type: "uri", url: decodeText(uriObj) ?? "" };
          }
          default:
            return { type: "unsupported" };
        }
      };

      const getMkCaption = (dict: PDFDict): string | null => {
        try {
          const mkObj = dict.lookup(PDFName.of("MK"));
          if (!(mkObj instanceof PDFDict)) return null;
          const caObj = mkObj.lookup(PDFName.of("CA"));
          return decodeText(caObj);
        } catch {
          return null;
        }
      };

      const getActionFromDict = (dict: PDFDict): ButtonAction | null => {
        try {
          return parseActionDict(dict.lookup(PDFName.of("A")));
        } catch {
          return null;
        }
      };

      const buttonNames = new Set(buttons.map((b) => b.name));

      for (const field of form.getFields()) {
        const name = field.getName();
        if (!buttonNames.has(name)) continue;

        try {
          const acroField = (field as unknown as PDFFieldInternal).acroField;
          if (!acroField?.dict) continue;

          const info: { label?: string; action?: ButtonAction } = {};

          // Try widget dicts first (each widget can have its own /MK and /A)
          const widgets = acroField.getWidgets?.() ?? [];
          for (const widget of widgets) {
            if (!info.label) {
              const label = getMkCaption(widget.dict);
              if (label) info.label = label;
            }
            if (!info.action) {
              const action = getActionFromDict(widget.dict);
              if (action) info.action = action;
            }
            if (info.label && info.action) break;
          }

          // Fall back to field-level dict
          if (!info.label) {
            const label = getMkCaption(acroField.dict);
            if (label) info.label = label;
          }
          if (!info.action) {
            const action = getActionFromDict(acroField.dict);
            if (action) info.action = action;
          }

          // Also check /AA (Additional Actions) → /U (Mouse Up) if no /A found
          if (!info.action) {
            try {
              const aaObj = acroField.dict.lookup(PDFName.of("AA"));
              if (aaObj instanceof PDFDict) {
                const uObj = aaObj.lookup(PDFName.of("U"));
                const action = parseActionDict(uObj);
                if (action) info.action = action;
              }
            } catch {
              /* non-critical */
            }
          }

          if (info.label || info.action) {
            result.set(name, info);
          }
        } catch {
          /* skip individual field errors */
        }
      }
    } catch (e) {
      console.warn("[PdfiumFormProvider] Failed to extract button info:", e);
    }

    return result;
  }

  private findOptionByLabel(
    m: Awaited<ReturnType<typeof getPdfiumModule>>,
    formEnvPtr: number,
    annotPtr: number,
    optCount: number,
    label: string,
  ): number {
    for (let oi = 0; oi < optCount; oi++) {
      const len = m.FPDFAnnot_GetOptionLabel(formEnvPtr, annotPtr, oi, 0, 0);
      if (len <= 0) continue;
      const buf = m.pdfium.wasmExports.malloc(len);
      m.FPDFAnnot_GetOptionLabel(formEnvPtr, annotPtr, oi, buf, len);
      const text = readUtf16(m, buf, len);
      m.pdfium.wasmExports.free(buf);
      if (text === label) return oi;
    }
    return -1;
  }

  async fillForm(
    file: File | Blob,
    values: Record<string, string>,
    flatten: boolean,
    fields: readonly FormField[] = [],
  ): Promise<Blob> {
    const fieldByName = new Map(fields.map((f) => [f.name, f]));
    const arrayBuffer = await file.arrayBuffer();
    const m = await getPdfiumModule();
    const docPtr = await openRawDocumentSafe(arrayBuffer);

    try {
      const formInfoPtr = m.PDFiumExt_OpenFormFillInfo();
      const formEnvPtr = m.PDFiumExt_InitFormFillEnvironment(
        docPtr,
        formInfoPtr,
      );
      if (!formEnvPtr) {
        throw new Error("PDFium: failed to initialise form environment");
      }

      const pageCount = m.FPDF_GetPageCount(docPtr);

      // Radio widgets are told apart by their position within the field, in the same
      // page-then-annotation order extractFormFields reports them.
      const radioWidgetIdx = new Map<string, number>();

      for (let pageIdx = 0; pageIdx < pageCount; pageIdx++) {
        const pagePtr = m.FPDF_LoadPage(docPtr, pageIdx);
        if (!pagePtr) continue;
        m.FORM_OnAfterLoadPage(pagePtr, formEnvPtr);

        const annotCount = m.FPDFPage_GetAnnotCount(pagePtr);
        for (let ai = 0; ai < annotCount; ai++) {
          const annotPtr = m.FPDFPage_GetAnnot(pagePtr, ai);
          if (!annotPtr) continue;
          if (m.FPDFAnnot_GetSubtype(annotPtr) !== FPDF_ANNOT_WIDGET) {
            m.FPDFPage_CloseAnnot(annotPtr);
            continue;
          }

          const nl = m.FPDFAnnot_GetFormFieldName(formEnvPtr, annotPtr, 0, 0);
          let fieldName = "";
          if (nl > 0) {
            const nb = m.pdfium.wasmExports.malloc(nl);
            m.FPDFAnnot_GetFormFieldName(formEnvPtr, annotPtr, nb, nl);
            fieldName = readUtf16(m, nb, nl);
            m.pdfium.wasmExports.free(nb);
          }

          if (!fieldName || !(fieldName in values)) {
            m.FPDFPage_CloseAnnot(annotPtr);
            continue;
          }

          const value = values[fieldName];
          const fieldType = m.FPDFAnnot_GetFormFieldType(formEnvPtr, annotPtr);

          try {
            if (fieldType === PDF_FORM_FIELD_TYPE.TEXTFIELD) {
              m.FORM_SetFocusedAnnot(formEnvPtr, annotPtr);
              m.FORM_SelectAllText(formEnvPtr, pagePtr);
              const wPtr = m.pdfium.wasmExports.malloc((value.length + 1) * 2);
              m.pdfium.stringToUTF16(value, wPtr, (value.length + 1) * 2);
              m.FORM_ReplaceSelection(formEnvPtr, pagePtr, wPtr);
              m.pdfium.wasmExports.free(wPtr);
              m.FORM_ForceToKillFocus(formEnvPtr);
            } else if (fieldType === PDF_FORM_FIELD_TYPE.CHECKBOX) {
              // Toggle checkbox using the same approach as @embedpdf engine:
              // Focus → Enter key (FORM_OnChar with keycode 13) → Kill focus.
              // Click simulation (FORM_OnLButtonDown/Up) does NOT reliably
              // persist checkbox state changes in headless/offscreen mode.
              const isCurrentlyChecked = m.FPDFAnnot_IsChecked(
                formEnvPtr,
                annotPtr,
              );
              const shouldBeChecked = value !== "" && value !== "Off";
              if (isCurrentlyChecked !== shouldBeChecked) {
                const ENTER_KEY = 13;
                m.FORM_SetFocusedAnnot(formEnvPtr, annotPtr);
                m.FORM_OnChar(formEnvPtr, pagePtr, ENTER_KEY, 0);
                m.FORM_ForceToKillFocus(formEnvPtr);
              }
            } else if (fieldType === PDF_FORM_FIELD_TYPE.RADIOBUTTON) {
              const currentIdx = radioWidgetIdx.get(fieldName) ?? 0;
              radioWidgetIdx.set(fieldName, currentIdx + 1);

              const widgetValue =
                fieldByName.get(fieldName)?.widgets?.[currentIdx]?.exportValue;
              if (widgetValue !== undefined && widgetValue === value) {
                const isAlreadyChecked = m.FPDFAnnot_IsChecked(
                  formEnvPtr,
                  annotPtr,
                );
                if (!isAlreadyChecked) {
                  const ENTER_KEY = 13;
                  m.FORM_SetFocusedAnnot(formEnvPtr, annotPtr);
                  m.FORM_OnChar(formEnvPtr, pagePtr, ENTER_KEY, 0);
                  m.FORM_ForceToKillFocus(formEnvPtr);
                }
              }
            } else if (
              fieldType === PDF_FORM_FIELD_TYPE.COMBOBOX ||
              fieldType === PDF_FORM_FIELD_TYPE.LISTBOX
            ) {
              // FORM_SetIndexSelected requires the annotation to be focused first.
              m.FORM_SetFocusedAnnot(formEnvPtr, annotPtr);

              const field = fieldByName.get(fieldName);
              const wanted =
                fieldType === PDF_FORM_FIELD_TYPE.LISTBOX && field?.multiSelect
                  ? decodeMultiValue(value)
                  : value
                    ? [value]
                    : [];
              const optCount = m.FPDFAnnot_GetOptionCount(formEnvPtr, annotPtr);
              // /Opt export values and PDFium's option indices share one order.
              const wantedIdx = new Set<number>();
              for (const w of wanted) {
                let oi = field?.options?.indexOf(w) ?? -1;
                if (oi < 0 || oi >= optCount) {
                  oi = this.findOptionByLabel(
                    m,
                    formEnvPtr,
                    annotPtr,
                    optCount,
                    w,
                  );
                }
                if (oi >= 0) wantedIdx.add(oi);
              }

              for (let oi = 0; oi < optCount; oi++) {
                const selected = m.FPDFAnnot_IsOptionSelected(
                  formEnvPtr,
                  annotPtr,
                  oi,
                );
                const want = wantedIdx.has(oi);
                if (selected !== want) {
                  m.FORM_SetIndexSelected(formEnvPtr, pagePtr, oi, want);
                }
              }

              // An editable combo keeps a typed value that matches no option.
              if (
                wantedIdx.size === 0 &&
                wanted.length > 0 &&
                field?.editable
              ) {
                m.FORM_SelectAllText(formEnvPtr, pagePtr);
                const wPtr = m.pdfium.wasmExports.malloc(
                  (value.length + 1) * 2,
                );
                m.pdfium.stringToUTF16(value, wPtr, (value.length + 1) * 2);
                m.FORM_ReplaceSelection(formEnvPtr, pagePtr, wPtr);
                m.pdfium.wasmExports.free(wPtr);
              }

              m.FORM_ForceToKillFocus(formEnvPtr);
            }
          } catch (err) {
            console.warn(
              `[PdfiumFormProvider] Failed to set "${fieldName}":`,
              err,
            );
          }

          m.FPDFPage_CloseAnnot(annotPtr);
        }

        if (flatten) {
          m.FPDFPage_Flatten(pagePtr, FLAT_PRINT);
        }

        m.FORM_OnBeforeClosePage(pagePtr, formEnvPtr);
        m.FPDF_ClosePage(pagePtr);
      }

      m.PDFiumExt_ExitFormFillEnvironment(formEnvPtr);
      m.PDFiumExt_CloseFormFillInfo(formInfoPtr);

      const savedBytes = await saveRawDocument(docPtr);
      if (flatten) return pruneAcroForm(savedBytes);
      return new Blob([savedBytes], { type: "application/pdf" });
    } finally {
      closeDocAndFreeBuffer(m, docPtr);
    }
  }
}

/**
 * PDFium's flatten burns the widget appearances into the page content and drops the
 * widget annotations, but leaves /AcroForm pointing at them; viewers then still treat
 * the file as a form. Removing the entry finishes the job.
 */
async function pruneAcroForm(bytes: ArrayBuffer | Uint8Array): Promise<Blob> {
  const { PDFDocument, PDFName } = await import("@cantoo/pdf-lib");
  const doc = await PDFDocument.load(bytes, {
    ignoreEncryption: true,
    updateMetadata: false,
  });
  doc.catalog.delete(PDFName.of("AcroForm"));
  const pruned = await doc.save({ useObjectStreams: false });
  return new Blob([new Uint8Array(pruned)], { type: "application/pdf" });
}
