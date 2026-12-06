/**
 * Left panel for Prepare mode: pick a field type to draw (FormFieldCreationOverlay), or select,
 * edit and delete existing and queued fields (FormFieldEditOverlay).
 */
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import {
  Alert,
  Text,
  Group,
  Collapse,
  Paper,
  NumberInput,
  ScrollArea,
  Tooltip,
} from "@mantine/core";
import { Button } from "@editor/ui/Button";
import { ActionIcon } from "@editor/ui/ActionIcon";
import { useTranslation } from "react-i18next";
import { Icon } from "@editor/ui/Icon";
import { useViewer } from "@editor/contexts/ViewerContext";
import { useFormFill } from "@editor/tools/formFill/FormFillContext";
import type {
  FormField,
  FormFieldStyle,
  ModifyFieldDefinition,
} from "@editor/tools/formFill/types";
import {
  FIELD_TYPE_ICON,
  FIELD_TYPE_COLOR,
} from "@editor/tools/formFill/fieldMeta";
import {
  FormFieldPropertyEditor,
  type EditableFieldProps,
} from "@editor/tools/formFill/FormFieldPropertyEditor";
import { isTextEntryTarget } from "@editor/tools/formFill/usePageScale";
import {
  currentCoords,
  type FieldGeometry,
} from "@editor/tools/formFill/formCoordinateUtils";
import { readFieldStyles } from "@editor/services/pdfForms/fieldStyles";
import { ArrangeBar } from "@editor/tools/formFill/ArrangeBar";
import { Checkbox } from "@editor/ui/Checkbox";
import { SegmentedControl } from "@editor/ui/SegmentedControl";
import { PendingFields } from "@editor/tools/formFill/PendingFields";
import {
  CREATABLE_FIELD_TYPES,
  type CreatableFieldType,
} from "@editor/tools/formFill/types";
import { SkippedEditsAlert } from "@editor/tools/formFill/SkippedEditsAlert";
import styles from "@editor/tools/formFill/FormFill.module.css";
import { privateContentClassName } from "@editor/components/shared/privateContentClassName";

const TYPE_LABEL: Record<
  CreatableFieldType,
  { key: string; fallback: string }
> = {
  text: { key: "formFill.fieldTypes.text", fallback: "Text" },
  checkbox: { key: "formFill.fieldTypes.checkbox", fallback: "Checkbox" },
  combobox: { key: "formFill.fieldTypes.combobox", fallback: "Dropdown" },
  listbox: { key: "formFill.fieldTypes.listbox", fallback: "List box" },
  radio: { key: "formFill.fieldTypes.radio", fallback: "Radio" },
  button: { key: "formFill.fieldTypes.button", fallback: "Button" },
  signature: { key: "formFill.fieldTypes.signature", fallback: "Signature" },
};

interface FormFieldPreparePanelProps {
  currentFile: File | Blob | null;
  onSave: () => Promise<boolean>;
  saving: boolean;
  changeCount: number;
}

function editorValue(
  field: FormField,
  staged?: ModifyFieldDefinition,
  stored?: FormFieldStyle,
): EditableFieldProps {
  return {
    name: staged?.name ?? field.name,
    label: staged?.label ?? field.label,
    type: staged?.type ?? field.type,
    defaultValue: staged?.defaultValue ?? field.value,
    tooltip: staged?.tooltip ?? field.tooltip ?? "",
    fontSize: staged?.fontSize ?? field.widgets?.[0]?.fontSize,
    textColor: staged?.textColor ?? stored?.textColor,
    fillColor: staged?.fillColor ?? stored?.fillColor,
    borderColor: staged?.borderColor ?? stored?.borderColor,
    borderWidth: staged?.borderWidth ?? stored?.borderWidth,
    textAlign: staged?.textAlign ?? stored?.textAlign,
    required: staged?.required ?? field.required,
    readOnly: staged?.readOnly ?? field.readOnly,
    multiline: staged?.multiline ?? field.multiline,
    multiSelect: staged?.multiSelect ?? field.multiSelect,
    options: staged?.options ?? field.options ?? [],
    // Test for the staged KEY, not its value, or an explicit clear reads as
    // "unchanged" and the input snaps back.
    maxLength:
      staged && "maxLength" in staged
        ? staged.maxLength
        : (field.maxLength ?? undefined),
    buttonAction:
      staged && "buttonAction" in staged
        ? staged.buttonAction
        : (field.buttonActionSpec ?? undefined),
  };
}

function NoFieldsMessage() {
  const { t } = useTranslation();
  const { state, pendingFields } = useFormFill();
  if (state.fields.length > 0 || pendingFields.length > 0 || state.loading)
    return null;
  return (
    <Text size="xs" c="dimmed" ta="center" py="md">
      {t("formFill.modify.empty", "This PDF has no form fields yet.")}
    </Text>
  );
}

function GoToPageButton({ pageIdx }: { pageIdx: number }) {
  const { t } = useTranslation();
  const { scrollActions } = useViewer();
  const label = t("formFill.goToPage", "Go to this page");
  return (
    <Tooltip label={label} withArrow>
      <ActionIcon
        size="sm"
        variant="tertiary"
        aria-label={label}
        data-testid={`form-page-goto-${pageIdx}`}
        onClick={(e) => {
          e.stopPropagation();
          scrollActions.scrollToPage(pageIdx + 1);
        }}
      >
        <Icon name="locate-fixed" size={15} />
      </ActionIcon>
    </Tooltip>
  );
}

interface PageHeaderProps {
  pageIdx: number;
  first: boolean;
  collapsed: boolean;
  fieldCount: number;
  onToggle: () => void;
}

function PageHeader({
  pageIdx,
  first,
  collapsed,
  fieldCount,
  onToggle,
}: PageHeaderProps) {
  const { t } = useTranslation();
  return (
    <div
      className={styles.pageDivider}
      style={{
        ...(first ? { marginTop: 0 } : {}),
        cursor: "pointer",
        display: "flex",
        alignItems: "center",
        gap: 4,
      }}
      onClick={onToggle}
      data-testid={`form-page-header-${pageIdx}`}
    >
      <Icon
        name="chevron-down"
        size={16}
        style={{
          transform: collapsed ? "rotate(-90deg)" : undefined,
          transition: "transform 120ms",
        }}
      />
      <Text className={styles.pageDividerLabel}>
        {t("formFill.page", "Page")} {pageIdx + 1}
      </Text>
      <Text size="xs" c="dimmed">
        {fieldCount}
      </Text>
      <GoToPageButton pageIdx={pageIdx} />
    </div>
  );
}

function DeleteToggleButton({
  fieldName,
  deleted,
}: {
  fieldName: string;
  deleted: boolean;
}) {
  const { t } = useTranslation();
  const { toggleFieldDeleted } = useFormFill();
  const label = deleted
    ? t("formFill.modify.restore", "Restore")
    : t("formFill.modify.delete", "Delete");
  return (
    <Tooltip label={label} withArrow>
      <ActionIcon
        size="sm"
        variant="tertiary"
        accent={deleted ? "default" : "danger"}
        aria-label={label}
        onClick={(e) => {
          e.stopPropagation();
          toggleFieldDeleted(fieldName);
        }}
        data-testid={`form-modify-delete-${fieldName}`}
      >
        <Icon name={deleted ? "rotate-ccw-clock" : "trash"} size={16} />
      </ActionIcon>
    </Tooltip>
  );
}

function FieldGeometryInputs({
  field,
  pageIdx,
}: {
  field: FormField;
  pageIdx: number;
}) {
  const { t } = useTranslation();
  const { modifiedFields, stageModification } = useFormFill();
  const coords = currentCoords(field, modifiedFields[field.name]);
  if (!coords) return null;
  // Resizing a group here would only resize its first widget.
  const multiWidget = (field.widgets?.length ?? 0) > 1;
  const stageGeometry = (patch: Partial<FieldGeometry>) =>
    stageModification(field.name, { pageIndex: pageIdx, ...coords, ...patch });
  return (
    <Group gap={6} mt="xs" grow>
      <NumberInput
        size="xs"
        label="X"
        value={Math.round(coords.x)}
        onChange={(v) => typeof v === "number" && stageGeometry({ x: v })}
      />
      <NumberInput
        size="xs"
        label="Y"
        value={Math.round(coords.y)}
        onChange={(v) => typeof v === "number" && stageGeometry({ y: v })}
      />
      <NumberInput
        size="xs"
        label="W"
        value={Math.round(coords.width)}
        min={1}
        disabled={multiWidget}
        description={
          multiWidget
            ? t("formFill.modify.groupSizeHint", "Use Option size")
            : undefined
        }
        onChange={(v) => typeof v === "number" && stageGeometry({ width: v })}
      />
      <NumberInput
        size="xs"
        label="H"
        value={Math.round(coords.height)}
        min={1}
        disabled={multiWidget}
        onChange={(v) => typeof v === "number" && stageGeometry({ height: v })}
      />
    </Group>
  );
}

/** What the file stores for each field's look, read once per document while Prepare is open. */
const StoredStylesContext = createContext<Record<string, FormFieldStyle>>({});

function FieldEditor({
  field,
  pageIdx,
  open,
}: {
  field: FormField;
  pageIdx: number;
  open: boolean;
}) {
  const { modifiedFields, stageModification } = useFormFill();
  const storedStyles = useContext(StoredStylesContext);
  // Built only while open: Collapse keeps its children mounted, so every
  // unopened row would otherwise carry a full property editor.
  if (!open) return null;
  return (
    <div style={{ marginTop: 8 }} onClick={(e) => e.stopPropagation()}>
      <FormFieldPropertyEditor
        value={editorValue(
          field,
          modifiedFields[field.name],
          storedStyles[field.name],
        )}
        onChange={(patch) =>
          stageModification(field.name, patch as Partial<ModifyFieldDefinition>)
        }
        showName
        allowTypeChange
      />

      <FieldGeometryInputs field={field} pageIdx={pageIdx} />
    </div>
  );
}

interface FieldRowProps {
  field: FormField;
  pageIdx: number;
  selectedRowRef: RefObject<HTMLDivElement | null>;
}

function FieldRow({ field, pageIdx, selectedRowRef }: FieldRowProps) {
  const { t } = useTranslation();
  const {
    selectedFieldName,
    setSelectedField,
    deletedFieldNames,
    arrangeSelection,
    toggleArrangeSelection,
  } = useFormFill();
  const selected = selectedFieldName === field.name;
  const deleted = deletedFieldNames.includes(field.name);
  const editing = selected && !deleted;
  return (
    <Paper
      ref={selected ? selectedRowRef : undefined}
      withBorder
      p={6}
      radius="sm"
      style={{
        cursor: "pointer",
        borderColor: selected ? "var(--mantine-color-blue-5)" : undefined,
        opacity: deleted ? 0.55 : 1,
      }}
      onClick={() => setSelectedField(selected ? null : field.name)}
      data-testid={`form-modify-row-${field.name}`}
    >
      <Group gap={6} wrap="nowrap" justify="space-between">
        <Group gap={6} wrap="nowrap" style={{ minWidth: 0 }}>
          <span
            onClick={(e) => e.stopPropagation()}
            style={{ display: "flex" }}
          >
            <Checkbox
              aria-label={t("formFill.arrange.mark", "Select for arranging")}
              checked={arrangeSelection.includes(field.name)}
              disabled={deleted}
              onChange={() => toggleArrangeSelection(field.name)}
              data-testid={`form-arrange-mark-${field.name}`}
            />
          </span>
          <span
            style={{
              color: `var(--mantine-color-${FIELD_TYPE_COLOR[field.type]}-6)`,
              display: "flex",
            }}
          >
            <Icon name={FIELD_TYPE_ICON[field.type]} size={16} />
          </span>
          <Text
            size="xs"
            truncate
            td={deleted ? "line-through" : undefined}
            className={privateContentClassName}
          >
            {field.label || field.name}
          </Text>
        </Group>
        <DeleteToggleButton fieldName={field.name} deleted={deleted} />
      </Group>

      <Collapse in={editing}>
        <FieldEditor field={field} pageIdx={pageIdx} open={editing} />
      </Collapse>
    </Paper>
  );
}

interface PageSectionProps {
  pageIdx: number;
  fields: FormField[];
  first: boolean;
  collapsed: boolean;
  onToggle: () => void;
  selectedRowRef: RefObject<HTMLDivElement | null>;
}

function PageSection({
  pageIdx,
  fields,
  first,
  collapsed,
  onToggle,
  selectedRowRef,
}: PageSectionProps) {
  return (
    <>
      <PageHeader
        pageIdx={pageIdx}
        first={first}
        collapsed={collapsed}
        fieldCount={fields.length}
        onToggle={onToggle}
      />

      <Collapse in={!collapsed}>
        {fields.map((field) => (
          <FieldRow
            key={field.name}
            field={field}
            pageIdx={pageIdx}
            selectedRowRef={selectedRowRef}
          />
        ))}
      </Collapse>
    </>
  );
}

export function FormFieldPreparePanel({
  currentFile,
  onSave,
  saving,
  changeCount,
}: FormFieldPreparePanelProps) {
  const { t } = useTranslation();
  const {
    state,
    selectedFieldName,
    setSelectedField,
    hasUncommittedChanges,
    pendingFields,
    dragActiveRef,
    creationType,
    setCreationType,
    setPreviewing,
    tabOrder,
    setTabOrder,
  } = useFormFill();
  const typeLabel = (type: CreatableFieldType) =>
    t(TYPE_LABEL[type].key, TYPE_LABEL[type].fallback);

  const selectedRowRef = useRef<HTMLDivElement>(null);

  const [storedStyles, setStoredStyles] = useState<
    Record<string, FormFieldStyle>
  >({});
  useEffect(() => {
    if (!currentFile) return;
    let cancelled = false;
    readFieldStyles(currentFile)
      .then((styles) => {
        if (!cancelled) setStoredStyles(styles);
      })
      .catch(() => {
        if (!cancelled) setStoredStyles({});
      });
    return () => {
      cancelled = true;
    };
  }, [currentFile]);

  // A long form is easier to scan a page at a time; pages start open so nothing hides itself.
  const [collapsedPages, setCollapsedPages] = useState<Set<number>>(new Set());
  const togglePage = (pageIdx: number) =>
    setCollapsedPages((prev) => {
      const next = new Set(prev);
      if (next.has(pageIdx)) next.delete(pageIdx);
      else next.add(pageIdx);
      return next;
    });

  const { sortedPages, fieldsByPage } = useMemo(() => {
    const byPage = new Map<number, FormField[]>();
    for (const field of state.fields) {
      const pageIndex = field.widgets?.[0]?.pageIndex ?? 0;
      if (!byPage.has(pageIndex)) byPage.set(pageIndex, []);
      byPage.get(pageIndex)!.push(field);
    }
    return {
      sortedPages: Array.from(byPage.keys()).sort((a, b) => a - b),
      fieldsByPage: byPage,
    };
  }, [state.fields]);

  // Auto-scroll the list to the selected field (e.g. selected via the overlay).
  useEffect(() => {
    if (selectedFieldName && selectedRowRef.current) {
      selectedRowRef.current.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    }
  }, [selectedFieldName]);

  // Escape clears the selection. Lives here (single instance) so it still works
  // when the selected field's page has scrolled out of view and unmounted.
  useEffect(() => {
    if (!selectedFieldName) return;
    const onKey = (e: KeyboardEvent) => {
      // A drag owns Escape (the overlay cancels it), and an input owns its own.
      if (dragActiveRef.current || isTextEntryTarget(e.target)) return;
      if (e.key === "Escape") setSelectedField(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedFieldName, setSelectedField, dragActiveRef]);

  return (
    <div className={styles.root}>
      <div className={styles.header}>
        <Text size="xs" c="dimmed">
          {t(
            "formFill.prepare.hint",
            "Pick a field type and draw it on the page, or select a field to edit, move or delete it.",
          )}
        </Text>

        <Group gap={6} wrap="wrap">
          {CREATABLE_FIELD_TYPES.map((type) => {
            const armed = creationType === type;
            return (
              <Button
                key={type}
                size="sm"
                variant={armed ? "primary" : "secondary"}
                leftSection={<Icon name={FIELD_TYPE_ICON[type]} size={16} />}
                onClick={() => setCreationType(armed ? null : type)}
                data-testid={`form-create-type-${type}`}
              >
                {typeLabel(type)}
              </Button>
            );
          })}
        </Group>

        {creationType && (
          <Alert color="blue" variant="light" p="xs" radius="sm">
            <Text size="xs">
              {t(
                "formFill.create.placing",
                "Draw a {{type}} field on the page. Press Esc to stop.",
                { type: typeLabel(creationType) },
              )}
            </Text>
          </Alert>
        )}

        <SkippedEditsAlert />

        <NoFieldsMessage />
      </div>

      {pendingFields.length > 0 && <PendingFields />}
      {pendingFields.length > 0 && (
        <div style={{ padding: "6px 12px" }} data-testid="form-tab-order">
          <Text size="xs" c="dimmed" mb={4}>
            {t(
              "formFill.prepare.tabOrder",
              "Tab order on pages with new fields",
            )}
          </Text>
          <SegmentedControl
            size="xs"
            fullWidth
            ariaLabel={t(
              "formFill.prepare.tabOrder",
              "Tab order on pages with new fields",
            )}
            value={tabOrder ?? "row"}
            options={[
              { value: "row", label: t("formFill.prepare.tabRow", "Row") },
              {
                value: "column",
                label: t("formFill.prepare.tabColumn", "Column"),
              },
              {
                value: "structure",
                label: t("formFill.prepare.tabStructure", "Structure"),
              },
            ]}
            onChange={setTabOrder}
          />
        </div>
      )}
      <ArrangeBar />
      <ScrollArea className={styles.fieldList}>
        <StoredStylesContext.Provider value={storedStyles}>
          <div className={styles.fieldListInner}>
            {sortedPages.map((pageIdx, i) => (
              <PageSection
                key={pageIdx}
                pageIdx={pageIdx}
                fields={fieldsByPage.get(pageIdx)!}
                first={i === 0}
                collapsed={collapsedPages.has(pageIdx)}
                onToggle={() => togglePage(pageIdx)}
                selectedRowRef={selectedRowRef}
              />
            ))}
          </div>
        </StoredStylesContext.Provider>
      </ScrollArea>

      <div className={styles.footer}>
        <Tooltip
          label={t(
            "formFill.create.previewHelp",
            "Hold to see the fields as they will look once added, without the editing outlines.",
          )}
          openDelay={250}
          withArrow
        >
          <Button
            size="sm"
            variant="secondary"
            accent="neutral"
            fullWidth
            disabled={!hasUncommittedChanges}
            data-testid="form-prepare-preview"
            // Held, not toggled: releasing always restores the editing view, so preview
            // cannot be left switched on by accident.
            onPointerDown={() => setPreviewing(true)}
            onPointerUp={() => setPreviewing(false)}
            onPointerLeave={() => setPreviewing(false)}
            onPointerCancel={() => setPreviewing(false)}
            onBlur={() => setPreviewing(false)}
            leftSection={<Icon name="eye" size={20} />}
          >
            {t("formFill.create.preview", "Hold to preview")}
          </Button>
        </Tooltip>
        <Button
          size="sm"
          onClick={onSave}
          loading={saving}
          disabled={!currentFile || !hasUncommittedChanges}
          data-testid="form-prepare-commit"
        >
          {t("formFill.modify.commit", "Save {{count}} change(s)", {
            count: changeCount,
          })}
        </Button>
      </div>
    </div>
  );
}

export default FormFieldPreparePanel;
