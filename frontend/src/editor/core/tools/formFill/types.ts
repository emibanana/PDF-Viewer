/**
 * Types for the Form Fill PDF Viewer feature.
 * These mirror the backend FormFieldWithCoordinates model.
 */

export interface WidgetCoordinates {
  pageIndex: number;
  x: number; // PDF points, un-rotated, CSS upper-left origin
  y: number; // PDF points, un-rotated, CSS upper-left origin
  width: number; // PDF points
  height: number; // PDF points
  /** Export value for this specific widget (radio/checkbox only) */
  exportValue?: string;
  /** Font size in PDF points */
  fontSize?: number;
  /** CropBox height in PDF points; lets the editor reverse the Y-flip when writing coordinates back. */
  cropBoxHeight?: number;
}

export interface FormField {
  name: string;
  label: string;
  type: FormFieldType;
  /**
   * Current value. Radio: the selected widget's export value. Multi-select list box: a list
   * encoded by encodeMultiValue (formValues.ts).
   */
  value: string;
  /** Export values used for data binding */
  options: string[] | null;
  /** Human-readable display labels parallel to options. Null when same as options. */
  displayOptions: string[] | null;
  required: boolean;
  readOnly: boolean;
  multiSelect: boolean;
  multiline: boolean;
  tooltip: string | null;
  widgets: WidgetCoordinates[] | null;
  /** Visual label for push buttons (from /MK/CA in the PDF appearance dict) */
  buttonLabel?: string | null;
  /** Action descriptor for push buttons */
  buttonAction?: ButtonAction | null;
  /** The action as the editor spells it: "reset", "print" or "uri:<url>"; null when none or not expressible. */
  buttonActionSpec?: string | null;
  /** Text field /MaxLen; null or absent when unlimited. */
  maxLength?: number | null;
  /** Text field Comb flag: characters are spread across equal cells of /MaxLen. */
  comb?: boolean;
  /** Text field Password flag: the value is masked while typing. */
  password?: boolean;
  /** Combo box Edit flag: the user may type a value that is not in the list. */
  editable?: boolean;
  /** Pre-rendered appearance image for signed signature fields (data URL). */
  appearanceDataUrl?: string;
  /** Gap between radio options in points; derived from the drawn box when unset. */
  optionGap?: number;
  /** Radio option size in points; derived from the drawn box when unset. */
  optionSize?: number;
}

export type FormFieldType =
  | "text"
  | "checkbox"
  | "combobox"
  | "listbox"
  | "radio"
  | "button"
  | "signature";

/** "unsupported" covers JavaScript and SubmitForm actions, which are never run. */
export type ButtonActionType = "named" | "resetForm" | "uri" | "unsupported";

export interface ButtonAction {
  type: ButtonActionType;
  /** For 'named' actions: the PDF action name (e.g. 'Print', 'NextPage', 'PrevPage') */
  namedAction?: string;
  /** For 'uri' actions: the target URL */
  url?: string;
}

/** Field types that can be created/edited structurally through the editor. */
export type CreatableFieldType =
  | "text"
  | "checkbox"
  | "combobox"
  | "listbox"
  | "radio"
  | "button"
  | "signature";

export const CREATABLE_FIELD_TYPES: CreatableFieldType[] = [
  "text",
  "checkbox",
  "combobox",
  "listbox",
  "radio",
  "button",
  "signature",
];

/**
 * A new field queued for creation. Coordinates are CropBox-relative,
 * lower-left-origin PDF points - the reverse of what WidgetCoordinates carries.
 */
export interface NewFieldDefinition {
  name: string;
  label?: string;
  type: CreatableFieldType;
  pageIndex: number;
  x: number;
  y: number;
  width: number;
  height: number;
  required?: boolean;
  multiSelect?: boolean;
  options?: string[];
  defaultValue?: string;
  tooltip?: string;
  fontSize?: number;
  readOnly?: boolean;
  multiline?: boolean;
  maxLength?: number; // text only; >0 also makes it a comb field
  /** Text, dropdown and list colour as "#rrggbb". */
  textColor?: string;
  /** Widget background as "#rrggbb"; unset keeps it transparent. */
  fillColor?: string;
  /** Widget border colour as "#rrggbb". */
  borderColor?: string;
  /** Widget border width in points (0 for none). */
  borderWidth?: number;
  /** Text-field alignment. */
  textAlign?: "left" | "center" | "right";
  /** Push-button activation action: "reset" | "print" | "uri:<url>". */
  buttonAction?: string;
  /** Gap between radio options in points; derived from the drawn box when unset. */
  optionGap?: number;
  /** Radio option size in points; derived from the drawn box when unset. */
  optionSize?: number;
}

/**
 * A change to an existing field. Only non-undefined properties are applied.
 * Coordinates (when present) are CropBox-relative, lower-left-origin PDF points.
 */
export interface ModifyFieldDefinition {
  targetName: string;
  name?: string;
  label?: string;
  type?: FormFieldType;
  pageIndex?: number;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  required?: boolean;
  multiSelect?: boolean;
  options?: string[];
  defaultValue?: string;
  tooltip?: string;
  fontSize?: number;
  readOnly?: boolean;
  multiline?: boolean;
  maxLength?: number; // text only; >0 also makes it a comb field
  /** Text, dropdown and list colour as "#rrggbb". */
  textColor?: string;
  /** Widget background as "#rrggbb"; unset keeps it transparent. */
  fillColor?: string;
  /** Widget border colour as "#rrggbb". */
  borderColor?: string;
  /** Widget border width in points (0 for none). */
  borderWidth?: number;
  /** Text-field alignment. */
  textAlign?: "left" | "center" | "right";
  /** Push-button activation action: "reset" | "print" | "uri:<url>". */
  buttonAction?: string;
  /** Gap between radio options in points; derived from the drawn box when unset. */
  optionGap?: number;
  /** Radio option size in points; derived from the drawn box when unset. */
  optionSize?: number;
}

/** One requested edit the document could not take. The rest of the batch still applied. */
export interface SkippedFieldEdit {
  operation: "add" | "modify" | "delete";
  target?: string | null;
  reason?: string | null;
}

/** A batch of field edits applied in one save. */
export interface FieldEditBatch {
  /** Reading order for Tab on every page this batch adds fields to: row, column or structure. */
  tabOrder?: "row" | "column" | "structure";
  add?: NewFieldDefinition[];
  modify?: ModifyFieldDefinition[];
  delete?: string[];
}

/** The updated PDF plus whatever the writer could not apply. */
export interface FieldEditResult {
  blob: Blob;
  /** Capped at SKIPPED_EDITS_LISTED entries. */
  skipped: SkippedFieldEdit[];
  /** How many were skipped in total, which may exceed skipped.length. */
  skippedTotal: number;
}

/** The form tool's working mode. */
export type FormMode = "fill" | "prepare";

export interface FormFillState {
  /** Fields fetched from backend with coordinates */
  fields: FormField[];
  /** Current user-entered values keyed by field name */
  values: Record<string, string>;
  /** Whether a backend fetch is in progress */
  loading: boolean;
  /** Error message from fetch */
  error: string | null;
  /** Currently focused/selected field name */
  activeFieldName: string | null;
  /** Whether the form has been modified */
  isDirty: boolean;
  /** Current validation errors keyed by field name */
  validationErrors: Record<string, string>;
}

/** The look of an existing field as stored in the file, for the property editor. */
export interface FormFieldStyle {
  textColor?: string;
  fillColor?: string;
  borderColor?: string;
  borderWidth?: number;
  textAlign?: "left" | "center" | "right";
}
