/**
 * FormFillContext — React context for form fill state management.
 *
 * Delegates field extraction and filling to an IFormDataProvider (PDFium, local).
 *
 * Performance Architecture:
 * Form values are stored in a FormValuesStore (external to React state) to
 * avoid full context re-renders on every keystroke. Individual widgets
 * subscribe to their specific field via useFieldValue() + useSyncExternalStore,
 * so only the active widget re-renders when its value changes.
 *
 * The UI components (FormFieldOverlay, FormFill, FormFieldSidebar) consume
 * this context regardless of which provider is active.
 */
import React, {
  createContext,
  useCallback,
  useEffect,
  useContext,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { setPendingFormFill } from "@editor/services/pendingFormValues";
import { useDebouncedCallback } from "@mantine/hooks";
import { applyStagedGeometry } from "@editor/tools/formFill/formCoordinateUtils";
import type {
  FormField,
  FormFillState,
  WidgetCoordinates,
  FormMode,
  CreatableFieldType,
  NewFieldDefinition,
  ModifyFieldDefinition,
  SkippedFieldEdit,
  FieldEditBatch,
} from "@editor/tools/formFill/types";
import type { ArrangeBox } from "@editor/tools/formFill/arrangeUtils";
import { applyFieldEdits } from "@editor/services/pdfForms/fieldEdits";
import { pendingIdFrom } from "@editor/tools/formFill/pendingSelection";
import type { IFormDataProvider } from "@editor/tools/formFill/providers/types";
import { PdfiumFormProvider } from "@editor/tools/formFill/providers/PdfiumFormProvider";

/** Marks a skip report as belonging to whichever document the commit just produced. */
const PENDING_SKIP_REPORT = "__pending__";

/** A field queued for creation, with a client-side id for list keys. */
export interface PendingField extends NewFieldDefinition {
  id: string;
}

// ---------------------------------------------------------------------------
// FormValuesStore — external store for field values (outside React state)
// ---------------------------------------------------------------------------

type Listener = () => void;

/** New geometry for fields moved or resized together. */
export interface GeometryUpdates {
  pending: Record<string, ArrangeBox>;
  modified: Record<string, ArrangeBox & { pageIndex: number }>;
}

interface StagedEdits {
  pending: PendingField[];
  modified: Record<string, ModifyFieldDefinition>;
  deleted: string[];
}

/**
 * External store that holds form values outside of React state.
 *
 * This avoids triggering full context re-renders on every keystroke.
 * Components subscribe per-field via useSyncExternalStore, so only
 * the widget being edited re-renders.
 */
class FormValuesStore {
  private _fieldListeners = new Map<string, Set<Listener>>();
  private _globalListeners = new Set<Listener>();

  private _values: Record<string, string> = {};

  get values(): Record<string, string> {
    return this._values;
  }

  private _version = 0;

  get version(): number {
    return this._version;
  }

  getValue(fieldName: string): string {
    return this._values[fieldName] ?? "";
  }

  setValue(fieldName: string, value: string): void {
    if (this._values[fieldName] === value) return;
    this._values = { ...this._values, [fieldName]: value };
    this._version++;
    this._fieldListeners.get(fieldName)?.forEach((l) => l());
    this._globalListeners.forEach((l) => l());
  }

  /** Replace all values (e.g., on fetch or reset) */
  reset(values: Record<string, string> = {}): void {
    this._values = values;
    this._version++;
    for (const listeners of this._fieldListeners.values()) {
      listeners.forEach((l) => l());
    }
    this._globalListeners.forEach((l) => l());
  }

  /** Subscribe to a single field's value changes */
  subscribeField(fieldName: string, listener: Listener): () => void {
    if (!this._fieldListeners.has(fieldName)) {
      this._fieldListeners.set(fieldName, new Set());
    }
    this._fieldListeners.get(fieldName)!.add(listener);
    return () => {
      this._fieldListeners.get(fieldName)?.delete(listener);
    };
  }

  /** Subscribe to any value change */
  subscribeGlobal(listener: Listener): () => void {
    this._globalListeners.add(listener);
    return () => {
      this._globalListeners.delete(listener);
    };
  }
}

// ---------------------------------------------------------------------------
// Reducer — handles everything EXCEPT values (which live in FormValuesStore)
// ---------------------------------------------------------------------------

type Action =
  | { type: "FETCH_START" }
  | { type: "FETCH_SUCCESS"; fields: FormField[] }
  | { type: "FETCH_ERROR"; error: string }
  | { type: "MARK_DIRTY" }
  | { type: "SET_ACTIVE_FIELD"; fieldName: string | null }
  | { type: "SET_VALIDATION_ERRORS"; errors: Record<string, string> }
  | { type: "CLEAR_VALIDATION_ERROR"; fieldName: string }
  | { type: "MARK_CLEAN" }
  | { type: "RESET" };

const initialState: FormFillState = {
  fields: [],
  values: {}, // kept for backward compat but canonical values live in FormValuesStore
  loading: false,
  error: null,
  activeFieldName: null,
  isDirty: false,
  validationErrors: {},
};

function reducer(state: FormFillState, action: Action): FormFillState {
  switch (action.type) {
    case "FETCH_START":
      return { ...state, loading: true, error: null };
    case "FETCH_SUCCESS": {
      return {
        ...state,
        fields: action.fields,
        values: {}, // values managed by FormValuesStore
        loading: false,
        error: null,
        isDirty: false,
      };
    }
    case "FETCH_ERROR":
      return { ...state, loading: false, error: action.error };
    case "MARK_DIRTY":
      if (state.isDirty) return state; // avoid unnecessary re-render
      return { ...state, isDirty: true };
    case "SET_ACTIVE_FIELD":
      return { ...state, activeFieldName: action.fieldName };
    case "SET_VALIDATION_ERRORS": {
      // The debounce mints a fresh identical map ~3x/s while typing; without this every
      // keystroke re-renders every consumer and every mounted page overlay.
      const prev = state.validationErrors;
      const next = action.errors;
      const keys = Object.keys(next);
      if (
        keys.length === Object.keys(prev).length &&
        keys.every((k) => prev[k] === next[k])
      ) {
        return state;
      }
      return { ...state, validationErrors: next };
    }
    case "CLEAR_VALIDATION_ERROR": {
      if (!state.validationErrors[action.fieldName]) return state;
      const { [action.fieldName]: _, ...rest } = state.validationErrors;
      return { ...state, validationErrors: rest };
    }
    case "MARK_CLEAN":
      return { ...state, isDirty: false };
    case "RESET":
      return initialState;
    default:
      return state;
  }
}

export interface FormFillContextValue {
  state: FormFillState;
  /** Fetch form fields for the given file */
  fetchFields: (file: File | Blob, fileId?: string) => Promise<void>;
  /** Update a single field value */
  setValue: (fieldName: string, value: string) => void;
  /** Set the currently focused field */
  setActiveField: (fieldName: string | null) => void;
  /** Submit filled form and return the filled PDF blob */
  submitForm: (file: File | Blob, flatten?: boolean) => Promise<Blob>;
  /** Get field by name */
  getField: (fieldName: string) => FormField | undefined;
  /** Get fields for a specific page index */
  getFieldsForPage: (pageIndex: number) => FormField[];
  /** Get the current value for a field (reads from external store) */
  getValue: (fieldName: string) => string;
  /** Validate the current form state and return true if valid */
  validateForm: () => boolean;
  /** Clear all form state (fields, values, errors) */
  reset: () => void;
  /** Pre-computed map of page index to fields for performance */
  fieldsByPage: Map<number, FormField[]>;
  /** fieldsByPage with staged moves, resizes, retypes and deletions already applied. */
  effectiveFieldsByPage: Map<number, FormField[]>;
  /** The file ID that the current form fields belong to (null if no fields loaded) */
  forFileId: string | null;

  // --- Structural editing (create / modify modes) ---

  /** Current tool mode. */
  mode: FormMode;
  /** Switching Create/Modify keeps their shared design draft. */
  setMode: (mode: FormMode) => void;

  // --- Create mode ---
  /** Field type currently armed for placement (null = not placing). */
  creationType: CreatableFieldType | null;
  /** Steps back one staged edit; false when there was nothing left to undo. */
  undo: () => boolean;
  canUndo: boolean;
  /** Re-applies the edit the last undo took back; false when there is nothing to redo. */
  redo: () => boolean;
  canRedo: boolean;
  /**
   * Fields marked for arranging: committed names and pendingSelectionName ids, in the order
   * they were marked (the first is the reference for same-size operations).
   */
  /** Tab order for pages that receive new fields; unset leaves the writer's row default. */
  tabOrder: FieldEditBatch["tabOrder"];
  setTabOrder: (order: FieldEditBatch["tabOrder"]) => void;
  arrangeSelection: string[];
  toggleArrangeSelection: (name: string) => void;
  clearArrangeSelection: () => void;
  /**
   * Applies new geometry to many fields as one undoable step. Pending fields are keyed by
   * id; committed ones by name, with the page they are on.
   */
  applyGeometry: (updates: GeometryUpdates) => void;
  /** True while the user holds Preview, which hides the editing chrome. */
  previewing: boolean;
  setPreviewing: (previewing: boolean) => void;
  setCreationType: (type: CreatableFieldType | null) => void;
  /** Fields drawn but not yet committed to the PDF. */
  pendingFields: PendingField[];
  /** Queue a new field (id + default name auto-assigned). Returns the new id. */
  addPendingField: (
    field: Omit<NewFieldDefinition, "name"> & { name?: string },
  ) => string;
  updatePendingField: (id: string, patch: Partial<NewFieldDefinition>) => void;
  removePendingField: (id: string) => void;
  clearPendingFields: () => void;
  /**
   * Writes the staged adds, modifications and deletions into a copy of the PDF with pdf-lib
   * and hands it to `apply`. The draft is cleared only once `apply` succeeds.
   */
  commitDesign: (
    file: File | Blob,
    apply: (blob: Blob) => Promise<void>,
  ) => Promise<void>;
  discardDesign: () => void;
  discardValues: () => void;
  saving: boolean;
  setSaving: (saving: boolean) => void;

  // --- Modify mode ---
  /** Field currently selected for editing in modify mode. */
  selectedFieldName: string | null;
  setSelectedField: (name: string | null) => void;
  /** Staged (uncommitted) property/geometry changes, keyed by original field name. */
  modifiedFields: Record<string, ModifyFieldDefinition>;
  /** Merge a partial change for a field into the staged set. */
  stageModification: (
    targetName: string,
    patch: Partial<ModifyFieldDefinition>,
  ) => void;
  /** Discard staged changes for a single field. */
  clearModification: (targetName: string) => void;
  /** Field names marked for deletion. */
  deletedFieldNames: string[];
  /** Toggle a field's deletion mark. */
  toggleFieldDeleted: (name: string) => void;
  /** Discard all staged modifications and deletions. */
  clearModifications: () => void;

  /** True when create or modify mode has uncommitted work. */
  hasUncommittedChanges: boolean;

  /** Edits the last commit asked for but the document could not take. */
  skippedEdits: SkippedFieldEdit[];
  /** May exceed skippedEdits.length when the report was truncated. */
  skippedTotal: number;
  clearSkippedEdits: () => void;

  /** True while a field is being dragged, so Escape handlers elsewhere stand down. */
  dragActiveRef: React.MutableRefObject<boolean>;
}

const FormFillContext = createContext<FormFillContextValue | null>(null);

/**
 * Separate context for the values store.
 * This allows useFieldValue() to subscribe without depending on the main context.
 */
const FormValuesStoreContext = createContext<FormValuesStore | null>(null);

export const useFormFill = (): FormFillContextValue => {
  const ctx = useContext(FormFillContext);
  if (!ctx) {
    throw new Error("useFormFill must be used within a FormFillProvider");
  }
  return ctx;
};

/**
 * Subscribe to a single field's value. Only re-renders when that specific
 * field's value changes — not when any other form value changes.
 *
 * Uses useSyncExternalStore for tear-free reads.
 */
export function useFieldValue(fieldName: string): string {
  const store = useContext(FormValuesStoreContext);
  if (!store) {
    throw new Error("useFieldValue must be used within a FormFillProvider");
  }

  const subscribe = useCallback(
    (cb: () => void) => store.subscribeField(fieldName, cb),
    [store, fieldName],
  );
  const getSnapshot = useCallback(
    () => store.getValue(fieldName),
    [store, fieldName],
  );

  return useSyncExternalStore(subscribe, getSnapshot);
}

/**
 * Subscribe to all values (e.g., for progress counters or form submission).
 * Re-renders on every value change — use sparingly.
 */
export function useAllFormValues(): Record<string, string> {
  const store = useContext(FormValuesStoreContext);
  if (!store) {
    throw new Error("useAllFormValues must be used within a FormFillProvider");
  }

  const subscribe = useCallback(
    (cb: () => void) => store.subscribeGlobal(cb),
    [store],
  );
  const getSnapshot = useCallback(() => store.values, [store]);

  return useSyncExternalStore(subscribe, getSnapshot);
}

/** Singleton provider instance */
const pdfiumProvider = new PdfiumFormProvider();

export function FormFillProvider({
  children,
  provider: providerProp,
}: {
  children: React.ReactNode;
  /** Replaces the PDFium provider; for tests. */
  provider?: IFormDataProvider;
}) {
  const providerRef = useRef<IFormDataProvider>(providerProp ?? pdfiumProvider);
  providerRef.current = providerProp ?? pdfiumProvider;

  const [state, dispatch] = useReducer(reducer, initialState);
  const fieldsRef = useRef<FormField[]>([]);
  fieldsRef.current = state.fields;

  // Version counter to cancel stale async fetch responses.
  // Incremented on every fetchFields() and reset() call.
  const fetchVersionRef = useRef(0);

  // Track which file the current fields belong to
  const forFileIdRef = useRef<string | null>(null);
  const [forFileId, setForFileId] = useState<string | null>(null);

  // External values store — values live HERE, not in the reducer.
  // This prevents full context re-renders on every keystroke.
  const [valuesStore] = useState(() => new FormValuesStore());

  // --- Structural editing state (create / modify modes) ---
  const [mode, setModeState] = useState<FormMode>("fill");
  const [creationType, setCreationType] = useState<CreatableFieldType | null>(
    null,
  );
  const [pendingFields, setPendingFields] = useState<PendingField[]>([]);
  const [previewing, setPreviewing] = useState(false);
  const [saving, setSaving] = useState(false);

  // Undo covers the staged edits, which is what the user has been doing here; the applied
  // document keeps its own version history elsewhere.
  const undoStackRef = useRef<StagedEdits[]>([]);
  const [canUndo, setCanUndo] = useState(false);
  const [tabOrder, setTabOrder] = useState<FieldEditBatch["tabOrder"]>();
  const [arrangeSelection, setArrangeSelection] = useState<string[]>([]);
  const toggleArrangeSelection = useCallback((name: string) => {
    setArrangeSelection((prev) =>
      prev.includes(name) ? prev.filter((n) => n !== name) : [...prev, name],
    );
  }, []);
  const clearArrangeSelection = useCallback(() => setArrangeSelection([]), []);
  const redoStackRef = useRef<StagedEdits[]>([]);
  const [canRedo, setCanRedo] = useState(false);
  const liveEditsRef = useRef<StagedEdits>({
    pending: [],
    modified: {},
    deleted: [],
  });

  const snapshotLive = useCallback((): StagedEdits => {
    const live = liveEditsRef.current;
    return {
      pending: [...live.pending],
      modified: { ...live.modified },
      deleted: [...live.deleted],
    };
  }, []);

  const rememberForUndo = useCallback(() => {
    undoStackRef.current.push(snapshotLive());
    // A new edit ends the redo branch.
    redoStackRef.current = [];
    setCanRedo(false);
    // A long session should not grow without bound.
    if (undoStackRef.current.length > 50) undoStackRef.current.shift();
    setCanUndo(true);
  }, []);

  const restore = useCallback((previous: StagedEdits) => {
    setPendingFields(previous.pending);
    setModifiedFields(previous.modified);
    setDeletedFieldNames(previous.deleted);
    // A selection pointing at a field the undo removed would swallow the next click.
    setSelectedField((current) => {
      const id = pendingIdFrom(current);
      if (!id) return current;
      return previous.pending.some((f) => f.id === id) ? current : null;
    });
  }, []);

  const undo = useCallback(() => {
    const previous = undoStackRef.current.pop();
    setCanUndo(undoStackRef.current.length > 0);
    if (!previous) return false;
    redoStackRef.current.push(snapshotLive());
    setCanRedo(true);
    restore(previous);
    return true;
  }, [restore, snapshotLive]);

  const redo = useCallback(() => {
    const next = redoStackRef.current.pop();
    setCanRedo(redoStackRef.current.length > 0);
    if (!next) return false;
    undoStackRef.current.push(snapshotLive());
    setCanUndo(true);
    restore(next);
    return true;
  }, [restore, snapshotLive]);
  const [selectedFieldName, setSelectedField] = useState<string | null>(null);
  const [modifiedFields, setModifiedFields] = useState<
    Record<string, ModifyFieldDefinition>
  >({});
  const [deletedFieldNames, setDeletedFieldNames] = useState<string[]>([]);

  liveEditsRef.current = {
    pending: pendingFields,
    modified: modifiedFields,
    deleted: deletedFieldNames,
  };

  const [skippedEdits, setSkippedEdits] = useState<SkippedFieldEdit[]>([]);
  const [skippedTotal, setSkippedTotal] = useState(0);
  const clearSkippedEdits = useCallback(() => {
    setSkippedEdits([]);
    setSkippedTotal(0);
    skipReportFileIdRef.current = null;
  }, []);
  /** The file the current skip report describes, so it cannot outlive that document. */
  const skipReportFileIdRef = useRef<string | null>(null);
  const committingDesignRef = useRef(false);
  /** Which file the staged edits belong to, so they cannot be committed onto another. */
  const editedFileIdRef = useRef<string | null>(null);
  /** Survives an in-flight fetch, unlike forFileIdRef, so staged edits can be stamped. */
  const lastKnownFileIdRef = useRef<string | null>(null);
  /** Set by the edit overlay so other Escape handlers do not steal a drag's cancel. */
  const dragActiveRef = useRef(false);
  // Monotonic counter for client-side pending-field ids and default names.
  const pendingCounterRef = useRef(0);

  const clearEditingState = useCallback(() => {
    undoStackRef.current = [];
    redoStackRef.current = [];
    setCanUndo(false);
    setCanRedo(false);
    setArrangeSelection([]);
    setTabOrder(undefined);
    setCreationType(null);
    setPendingFields([]);
    setSelectedField(null);
    setModifiedFields({});
    setDeletedFieldNames([]);
    editedFileIdRef.current = null;
    setSkippedEdits([]);
    setSkippedTotal(0);
  }, []);

  const fetchFields = useCallback(
    async (file: File | Blob, fileId?: string) => {
      // Increment version so any in-flight fetch for a previous file is discarded.
      const version = ++fetchVersionRef.current;

      // Staged edits reference the previous document's fields; committing them against a
      // different file would edit the wrong PDF. Checked here, before any await, because
      // forFileIdRef is null for the whole fetch and the success path may never run.
      if (
        !committingDesignRef.current &&
        editedFileIdRef.current != null &&
        (fileId ?? null) !== editedFileIdRef.current
      ) {
        clearEditingState();
      }
      // A commit produces a new file id, so the first fetch after one adopts the report;
      // any later switch to a different document drops it.
      if (skipReportFileIdRef.current === PENDING_SKIP_REPORT) {
        skipReportFileIdRef.current = fileId ?? null;
      } else if (
        skipReportFileIdRef.current != null &&
        (fileId ?? null) !== skipReportFileIdRef.current
      ) {
        skipReportFileIdRef.current = null;
        setSkippedEdits([]);
        setSkippedTotal(0);
      }
      // Same document reloading means the typed values are still the user's; a different one
      // means they belong to a document that is no longer open.
      const sameDocument = (fileId ?? null) === lastKnownFileIdRef.current;
      const carried = sameDocument ? { ...valuesStore.values } : {};

      lastKnownFileIdRef.current = fileId ?? null;
      // Immediately clear previous state so FormFieldOverlay's stale-file guards
      // prevent rendering fields from a previous document during the fetch.
      forFileIdRef.current = null;
      setForFileId(null);
      valuesStore.reset({});
      dispatch({ type: "RESET" });
      // Deliberately keeps create/modify state: a re-fetch of the same document must not
      // wipe in-progress edits.
      dispatch({ type: "FETCH_START" });
      try {
        const fields = await providerRef.current.fetchFields(file);
        // If another fetch or reset happened while we were waiting, discard this result
        if (fetchVersionRef.current !== version) {
          console.debug(
            "[FormFill] Discarding stale fetch result (version mismatch)",
          );
          return;
        }

        // Initialise values in the external store
        const values: Record<string, string> = {};
        let edited = false;
        for (const field of fields) {
          const stored = field.value ?? "";
          values[field.name] = carried[field.name] ?? stored;
          edited = edited || values[field.name] !== stored;
        }
        valuesStore.reset(values);
        forFileIdRef.current = fileId ?? null;
        setForFileId(fileId ?? null);
        dispatch({ type: "FETCH_SUCCESS", fields });
        // After FETCH_SUCCESS, which clears the flag; and only when a value genuinely differs,
        // or the unsaved-changes prompt cries wolf on every navigation.
        if (edited) {
          dispatch({ type: "MARK_DIRTY" });
        }
      } catch (err) {
        if (fetchVersionRef.current !== version) return; // stale
        const msg =
          (err instanceof Error ? err.message : undefined) ||
          "Failed to fetch form fields";
        dispatch({ type: "FETCH_ERROR", error: msg });
      }
    },
    [valuesStore, clearEditingState],
  );

  const validateFieldDebounced = useDebouncedCallback((fieldName: string) => {
    const field = fieldsRef.current.find((f) => f.name === fieldName);
    if (!field || !field.required) return;

    const val = valuesStore.getValue(fieldName);
    if (!val || val.trim() === "" || val === "Off") {
      dispatch({
        type: "SET_VALIDATION_ERRORS",
        errors: {
          ...state.validationErrors,
          [fieldName]: `${field.label} is required`,
        },
      });
    } else {
      dispatch({ type: "CLEAR_VALIDATION_ERROR", fieldName });
    }
  }, 300);

  const validateForm = useCallback((): boolean => {
    const errors: Record<string, string> = {};
    for (const field of fieldsRef.current) {
      const val = valuesStore.getValue(field.name);
      if (field.required && (!val || val.trim() === "" || val === "Off")) {
        errors[field.name] = `${field.label} is required`;
      }
    }
    dispatch({ type: "SET_VALIDATION_ERRORS", errors });
    return Object.keys(errors).length === 0;
  }, [valuesStore]);

  const setValue = useCallback(
    (fieldName: string, value: string) => {
      // Update external store (triggers per-field subscribers only)
      valuesStore.setValue(fieldName, value);
      // Mark form as dirty in React state (only triggers re-render once)
      dispatch({ type: "MARK_DIRTY" });
      validateFieldDebounced(fieldName);
    },
    [valuesStore, validateFieldDebounced],
  );

  const setActiveField = useCallback((fieldName: string | null) => {
    dispatch({ type: "SET_ACTIVE_FIELD", fieldName });
  }, []);

  const submitForm = useCallback(
    async (file: File | Blob, flatten = false) => {
      return providerRef.current.fillForm(
        file,
        valuesStore.values,
        flatten,
        fieldsRef.current,
      );
    },
    [valuesStore],
  );

  useEffect(() => {
    if (!state.isDirty) return;
    setPendingFormFill((pdf) => submitForm(pdf, false));
    return () => setPendingFormFill(null);
  }, [state.isDirty, submitForm]);

  const getField = useCallback(
    (fieldName: string) => fieldsRef.current.find((f) => f.name === fieldName),
    [],
  );

  const getFieldsForPage = useCallback(
    (pageIndex: number) =>
      fieldsRef.current.filter((f) =>
        f.widgets?.some((w: WidgetCoordinates) => w.pageIndex === pageIndex),
      ),
    [],
  );

  const getValue = useCallback(
    (fieldName: string) => valuesStore.getValue(fieldName),
    [valuesStore],
  );

  const reset = useCallback(() => {
    // Increment version to invalidate any in-flight fetch
    fetchVersionRef.current++;
    forFileIdRef.current = null;
    setForFileId(null);
    valuesStore.reset({});
    dispatch({ type: "RESET" });
    clearEditingState();
  }, [valuesStore, clearEditingState]);

  const discardValues = useCallback(() => {
    valuesStore.reset(
      Object.fromEntries(
        fieldsRef.current.map((field) => [field.name, field.value ?? ""]),
      ),
    );
    dispatch({ type: "MARK_CLEAN" });
    dispatch({ type: "SET_VALIDATION_ERRORS", errors: {} });
  }, [valuesStore]);

  const setMode = useCallback((next: FormMode) => {
    setCreationType(null);
    setPreviewing(false);
    setSelectedField(null);
    setModeState(next);
  }, []);

  // --- Create mode ---
  const addPendingField = useCallback(
    (field: Omit<NewFieldDefinition, "name"> & { name?: string }): string => {
      rememberForUndo();
      editedFileIdRef.current = lastKnownFileIdRef.current;
      const seq = ++pendingCounterRef.current;
      const id = `pending-${seq}`;
      // Friendly, readable default names that match how the viewer labels
      // fields, instead of cryptic "Field_5".
      const TYPE_DEFAULT_NAME: Record<string, string> = {
        text: "Text field",
        checkbox: "Checkbox",
        combobox: "Dropdown",
        listbox: "List",
        radio: "Radio group",
        button: "Button",
        signature: "Signature",
      };
      const defaultName =
        field.name?.trim() ||
        `${TYPE_DEFAULT_NAME[field.type] ?? "Field"} ${seq}`;
      // Choice/radio fields are useless without options, so seed defaults.
      const needsOptions =
        field.type === "combobox" ||
        field.type === "listbox" ||
        field.type === "radio";
      const options =
        field.options ?? (needsOptions ? ["Option 1", "Option 2"] : undefined);
      setPendingFields((prev) => [
        ...prev,
        { ...field, name: defaultName, options, id },
      ]);
      return id;
    },
    [],
  );

  const updatePendingField = useCallback(
    (id: string, patch: Partial<NewFieldDefinition>) => {
      rememberForUndo();
      setPendingFields((prev) =>
        prev.map((f) => (f.id === id ? { ...f, ...patch } : f)),
      );
    },
    [],
  );

  const removePendingField = useCallback(
    (id: string) => {
      rememberForUndo();
      setPendingFields((prev) => prev.filter((f) => f.id !== id));
    },
    [rememberForUndo],
  );

  const applyGeometry = useCallback(
    (updates: GeometryUpdates) => {
      rememberForUndo();
      editedFileIdRef.current = lastKnownFileIdRef.current;
      setPendingFields((prev) =>
        prev.map((f) =>
          updates.pending[f.id] ? { ...f, ...updates.pending[f.id] } : f,
        ),
      );
      setModifiedFields((prev) => {
        const next = { ...prev };
        for (const [name, geometry] of Object.entries(updates.modified)) {
          next[name] = { ...next[name], targetName: name, ...geometry };
        }
        return next;
      });
    },
    [rememberForUndo],
  );

  const clearPendingFields = useCallback(() => {
    setPendingFields([]);
    setCreationType(null);
  }, []);

  // --- Modify mode ---
  const stageModification = useCallback(
    (targetName: string, patch: Partial<ModifyFieldDefinition>) => {
      rememberForUndo();
      editedFileIdRef.current = lastKnownFileIdRef.current;
      setModifiedFields((prev) => ({
        ...prev,
        [targetName]: { ...prev[targetName], targetName, ...patch },
      }));
    },
    [],
  );

  const clearModification = useCallback((targetName: string) => {
    setModifiedFields((prev) => {
      if (!(targetName in prev)) return prev;
      const { [targetName]: _removed, ...rest } = prev;
      return rest;
    });
  }, []);

  const toggleFieldDeleted = useCallback((name: string) => {
    rememberForUndo();
    editedFileIdRef.current = lastKnownFileIdRef.current;
    setDeletedFieldNames((prev) =>
      prev.includes(name) ? prev.filter((n) => n !== name) : [...prev, name],
    );
  }, []);

  const clearModifications = useCallback(() => {
    setModifiedFields({});
    setDeletedFieldNames([]);
    setSelectedField(null);
  }, []);

  const commitDesign = useCallback(
    async (
      file: File | Blob,
      apply: (blob: Blob) => Promise<void>,
    ): Promise<void> => {
      const sourceFileId = lastKnownFileIdRef.current;
      committingDesignRef.current = true;
      try {
        const result = await applyFieldEdits(file, {
          add: pendingFields.map(({ id: _id, ...definition }) => definition),
          tabOrder,
          modify: Object.values(modifiedFields).filter(
            (edit) => !deletedFieldNames.includes(edit.targetName),
          ),
          delete: deletedFieldNames,
        });
        await apply(result.blob);
        clearEditingState();
        setSkippedEdits(result.skipped);
        setSkippedTotal(result.skippedTotal);
        skipReportFileIdRef.current =
          forFileIdRef.current ?? PENDING_SKIP_REPORT;
      } catch (error) {
        // A replacement fetch starts only after persistence. Reapplying its draft would
        // duplicate fields if storage succeeded but the viewer could not open the PDF.
        if (lastKnownFileIdRef.current !== sourceFileId) clearEditingState();
        throw error;
      } finally {
        committingDesignRef.current = false;
      }
    },
    [
      pendingFields,
      modifiedFields,
      deletedFieldNames,
      tabOrder,
      clearEditingState,
    ],
  );

  const hasUncommittedChanges =
    pendingFields.length > 0 ||
    Object.keys(modifiedFields).length > 0 ||
    deletedFieldNames.length > 0;

  const fieldsByPage = useMemo(() => {
    const map = new Map<number, FormField[]>();
    for (const field of state.fields) {
      const pageIdx = field.widgets?.[0]?.pageIndex ?? 0;
      if (!map.has(pageIdx)) map.set(pageIdx, []);
      map.get(pageIdx)!.push(field);
    }
    return map;
  }, [state.fields]);

  /**
   * The fields as they would look once the staged edits are applied. Drawing from this keeps one
   * visual per field that follows a drag, instead of a stale copy left at the old coordinates.
   */
  const effectiveFieldsByPage = useMemo(() => {
    const map = new Map<number, FormField[]>();
    const deleted = new Set(deletedFieldNames);
    for (const field of state.fields) {
      if (deleted.has(field.name)) continue;
      const staged = modifiedFields[field.name];
      const effective = staged ? applyStagedGeometry(field, staged) : field;
      const pageIdx = effective.widgets?.[0]?.pageIndex ?? 0;
      if (!map.has(pageIdx)) map.set(pageIdx, []);
      map.get(pageIdx)!.push(effective);
    }
    return map;
  }, [state.fields, modifiedFields, deletedFieldNames]);

  // Context value — does NOT depend on values, so keystrokes don't
  // trigger re-renders of all context consumers.
  const value = useMemo<FormFillContextValue>(
    () => ({
      state,
      fetchFields,
      setValue,
      setActiveField,
      submitForm,
      getField,
      getFieldsForPage,
      getValue,
      validateForm,
      reset,
      fieldsByPage,
      effectiveFieldsByPage,
      forFileId,
      // editing
      mode,
      setMode,
      creationType,
      previewing,
      setPreviewing,
      undo,
      canUndo,
      redo,
      canRedo,
      tabOrder,
      setTabOrder,
      arrangeSelection,
      toggleArrangeSelection,
      clearArrangeSelection,
      applyGeometry,
      setCreationType,
      pendingFields,
      addPendingField,
      updatePendingField,
      removePendingField,
      clearPendingFields,
      commitDesign,
      discardDesign: clearEditingState,
      discardValues,
      saving,
      setSaving,
      selectedFieldName,
      setSelectedField,
      modifiedFields,
      stageModification,
      clearModification,
      deletedFieldNames,
      toggleFieldDeleted,
      clearModifications,
      hasUncommittedChanges,
      skippedEdits,
      skippedTotal,
      clearSkippedEdits,
      dragActiveRef,
    }),
    [
      state,
      fetchFields,
      setValue,
      setActiveField,
      submitForm,
      getField,
      getFieldsForPage,
      getValue,
      validateForm,
      reset,
      fieldsByPage,
      effectiveFieldsByPage,
      forFileId,
      mode,
      setMode,
      creationType,
      previewing,
      setPreviewing,
      undo,
      canUndo,
      redo,
      canRedo,
      tabOrder,
      setTabOrder,
      arrangeSelection,
      toggleArrangeSelection,
      clearArrangeSelection,
      applyGeometry,
      pendingFields,
      addPendingField,
      updatePendingField,
      removePendingField,
      clearPendingFields,
      commitDesign,
      clearEditingState,
      discardValues,
      saving,
      selectedFieldName,
      modifiedFields,
      stageModification,
      clearModification,
      deletedFieldNames,
      toggleFieldDeleted,
      clearModifications,
      hasUncommittedChanges,
      skippedEdits,
      skippedTotal,
      clearSkippedEdits,
      dragActiveRef,
    ],
  );

  return (
    <FormValuesStoreContext.Provider value={valuesStore}>
      <FormFillContext.Provider value={value}>
        {children}
      </FormFillContext.Provider>
    </FormValuesStoreContext.Provider>
  );
}

export default FormFillContext;

/**
 * Fields whose PDF-baked visuals (button and signature appearance bitmaps) no longer match the
 * staged state. Those layers render from the un-edited file, so they must be hidden while editing
 * or they leave a ghost at the original rect.
 */
export function useStaleBakedFieldNames(): Set<string> {
  // Read the context directly: the viewer's appearance overlays render outside the form tool
  // (and in isolation in Storybook), where there is no provider and nothing is staged.
  const ctx = useContext(FormFillContext);
  const mode = ctx?.mode ?? "fill";
  const modifiedFields = ctx?.modifiedFields;
  const deletedFieldNames = ctx?.deletedFieldNames;
  return useMemo(() => {
    if (mode === "fill" || !modifiedFields || !deletedFieldNames) {
      return new Set<string>();
    }
    return new Set<string>([
      ...Object.keys(modifiedFields),
      ...deletedFieldNames,
    ]);
  }, [mode, modifiedFields, deletedFieldNames]);
}
