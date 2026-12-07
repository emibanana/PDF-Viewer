/**
 * Form Editor tool panel with two modes: Fill (enter values) and Prepare (add, edit and
 * delete the fields themselves).
 */
import React, {
  useEffect,
  useCallback,
  useState,
  useRef,
  useMemo,
} from "react";
import {
  Text,
  Alert,
  Switch,
  Loader,
  ScrollArea,
  Progress,
  Tooltip,
  Stack,
} from "@mantine/core";
import { createToolSteps } from "@editor/components/tools/shared/ToolStep";
import { SegmentedControl } from "@editor/ui/SegmentedControl";
import { UnsavedChangesDialog } from "@editor/components/shared/UnsavedChangesDialog";
import { Button } from "@editor/ui/Button";
import { ActionIcon } from "@editor/ui/ActionIcon";
import { useTranslation } from "react-i18next";
import {
  useFormFill,
  useAllFormValues,
} from "@editor/tools/formFill/FormFillContext";
import { useNavigation } from "@editor/contexts/NavigationContext";
import { useFieldShortcuts } from "@editor/tools/formFill/useFieldShortcuts";
import { useViewer } from "@editor/contexts/ViewerContext";
import { usePdfAccess } from "@editor/hooks/usePdfAccess";
import { pdfEditingLocked } from "@editor/services/pdfPermissions";
import { useAllFiles, useFileState } from "@editor/contexts/FileContext";
import { Skeleton } from "@mantine/core";
import { isStirlingFile, getFormFillFileId } from "@editor/types/fileContext";
import type { BaseToolProps } from "@editor/types/tool";
import type { FormField } from "@editor/tools/formFill/types";
import { FieldInput } from "@editor/tools/formFill/FieldInput";
import {
  FIELD_TYPE_ICON,
  FIELD_TYPE_COLOR,
} from "@editor/tools/formFill/fieldMeta";
import { Icon } from "@editor/ui/Icon";
import { FormFieldPreparePanel } from "@editor/tools/formFill/FormFieldPreparePanel";
import type { FormMode } from "@editor/tools/formFill/types";
import { assertFilesNotBlocked } from "@editor/services/policyFileGuard";
import { dispatchFormApply } from "@editor/tools/formFill/formFillEvents";
import { privateContentClassName } from "@editor/components/shared/privateContentClassName";
import styles from "@editor/tools/formFill/FormFill.module.css";
import { modShortcut } from "@editor/utils/hotkeys";

async function applyFormChanges(blob: Blob): Promise<void> {
  assertFilesNotBlocked();
  await dispatchFormApply(blob);
}

const FormFill = (_props: BaseToolProps) => {
  const { t } = useTranslation();
  const {
    selectedTool,
    registerUnsavedChangesChecker,
    unregisterUnsavedChangesChecker,
    setHasUnsavedChanges,
    registerNavigationWarningHandlers,
    unregisterNavigationWarningHandlers,
  } = useNavigation();
  const { state: fileState } = useFileState();

  const {
    state: formState,
    fetchFields,
    submitForm,
    setValue,
    setActiveField,
    validateForm,
    mode,
    setMode,
    hasUncommittedChanges,
    commitDesign,
    discardDesign,
    discardValues,
    pendingFields,
    modifiedFields,
    deletedFieldNames,
    saving,
    setSaving,
    setCreationType,
    setSelectedField,
    setPreviewing,
  } = useFormFill();

  const modeOptions = useMemo(
    () =>
      (["fill", "prepare"] as const).map((id) => {
        const label =
          id === "fill"
            ? t("formFill.mode.fill", "Fill")
            : t("formFill.mode.prepare", "Prepare");
        return {
          value: id,
          label: (
            // title carries the full label for locales where it has to ellipsise.
            <div className={styles.segmentedLabel} title={label}>
              <Icon
                name={id === "fill" ? "file-pen" : "wrench"}
                size="1rem"
                className={styles.modeTabIcon}
              />
              <span className={styles.segmentedInnerLabel}>{label}</span>
            </div>
          ),
        };
      }),
    [t],
  );

  const allValues = useAllFormValues();
  const { validationErrors } = formState;

  const { scrollActions, activeFileId } = useViewer();

  const [flatten, setFlatten] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const flattenChanged = flatten;

  const savingRef = useRef(false);

  const activeFieldRef = useRef<HTMLDivElement>(null);
  useFieldShortcuts();

  const isDirtyRef = useRef(formState.isDirty);
  isDirtyRef.current = formState.isDirty || flatten;

  // Values typed and fields drawn or edited but never applied are lost on navigation, so the
  // app's existing leave-warning needs to hear about them the way other tools report theirs.
  const hasUncommittedRef = useRef(false);
  hasUncommittedRef.current = hasUncommittedChanges;
  useEffect(() => {
    const checker = () =>
      hasUncommittedRef.current || isDirtyRef.current || savingRef.current;
    registerUnsavedChangesChecker(checker);
    return () => unregisterUnsavedChangesChecker(checker);
  }, [registerUnsavedChangesChecker, unregisterUnsavedChangesChecker]);

  // requestNavigation gates on this flag rather than on the checker above.
  useEffect(() => {
    setHasUnsavedChanges(
      hasUncommittedChanges || formState.isDirty || flatten || saving,
    );
  }, [
    hasUncommittedChanges,
    formState.isDirty,
    flatten,
    saving,
    setHasUnsavedChanges,
  ]);

  // Subscribing read: getFiles() during render doesn't re-run when the workbench
  // changes, so the panel kept showing the pre-hydration (or pre-version) file.
  const { files: activeFiles } = useAllFiles();
  const selectedFileIds = fileState.ui.selectedFileIds;
  const viewedFile = useMemo(() => {
    if (activeFiles.length === 0) return null;
    const viewed = activeFiles.find(
      (file) => isStirlingFile(file) && file.fileId === activeFileId,
    );
    if (viewed) return viewed;
    if (selectedFileIds.length > 0) {
      const sel = activeFiles.find(
        (f) => isStirlingFile(f) && selectedFileIds.includes(f.fileId),
      );
      if (sel) return sel;
    }
    return activeFiles[0];
  }, [activeFiles, selectedFileIds, activeFileId]);
  const pdfAccess = usePdfAccess(viewedFile);
  const editingLocked = pdfEditingLocked(pdfAccess);
  const currentFile = editingLocked ? null : viewedFile;

  const isActive = selectedTool === "formFill";

  // Arming lives in an app-level provider, so leaving the tool would otherwise keep the page
  // in crosshair mode and stage fields for whatever the user opened next.
  useEffect(() => {
    if (isActive) return;
    setCreationType(null);
    setSelectedField(null);
    setPreviewing(false);
  }, [isActive, setCreationType, setSelectedField, setPreviewing]);
  useEffect(() => {
    if (formState.activeFieldName && activeFieldRef.current) {
      activeFieldRef.current.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
    }
  }, [formState.activeFieldName]);

  const handleSave = useCallback(async (): Promise<boolean> => {
    if (
      savingRef.current ||
      formState.loading ||
      !currentFile ||
      !isStirlingFile(currentFile)
    )
      return false;
    if (mode === "fill" && !validateForm()) {
      setSaveError(
        t("formFill.requiredFieldsError", "Please fill in all required fields"),
      );
      return false;
    }
    savingRef.current = true;
    setSaving(true);
    setSaveError(null);
    try {
      assertFilesNotBlocked();
      if (mode === "fill") {
        await applyFormChanges(await submitForm(currentFile, flatten));
        setFlatten(false);
      } else {
        await commitDesign(currentFile, applyFormChanges);
      }
      return true;
    } catch (err) {
      setSaveError(
        (err instanceof Error ? err.message : undefined) ||
          t("formFill.applyFailed", "Could not apply the changes"),
      );
      return false;
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }, [
    formState.loading,
    currentFile,
    mode,
    validateForm,
    t,
    setSaving,
    submitForm,
    flatten,
    commitDesign,
  ]);

  const discardCurrentDraft = useCallback(() => {
    if (mode === "fill") {
      discardValues();
      setFlatten(false);
    } else {
      discardDesign();
    }
    setSaveError(null);
  }, [mode, discardValues, discardDesign]);

  useEffect(() => {
    if (!isActive) return;
    registerNavigationWarningHandlers({
      onApplyAndContinue: async () => {
        if (!(await handleSave()))
          throw new Error("Form changes could not be saved.");
      },
      onDiscardAndContinue: async () => {
        discardCurrentDraft();
      },
    });
    return () => unregisterNavigationWarningHandlers();
  }, [
    isActive,
    handleSave,
    discardCurrentDraft,
    registerNavigationWarningHandlers,
    unregisterNavigationWarningHandlers,
  ]);

  const [pendingMode, setPendingMode] = useState<FormMode | null>(null);
  const requestMode = useCallback(
    (next: FormMode) => {
      if (next === mode || saving || formState.loading) return;
      if (formState.isDirty || flatten || hasUncommittedChanges) {
        setPendingMode(next);
        return;
      }
      setSaveError(null);
      setMode(next);
    },
    [
      mode,
      saving,
      formState.loading,
      formState.isDirty,
      flatten,
      hasUncommittedChanges,
      setMode,
    ],
  );

  const discardAndSwitch = useCallback(() => {
    if (savingRef.current) return;
    discardCurrentDraft();
    if (pendingMode) setMode(pendingMode);
    setPendingMode(null);
  }, [discardCurrentDraft, pendingMode, setMode]);

  const applyAndSwitch = useCallback(async () => {
    const saved = await handleSave();
    if (saved && pendingMode) setMode(pendingMode);
    setPendingMode(null);
  }, [handleSave, pendingMode, setMode]);

  // Data loss prevention: warn on beforeunload if dirty
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (formState.isDirty || flatten || hasUncommittedChanges || saving) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [formState.isDirty, flatten, hasUncommittedChanges, saving]);

  const handleRefresh = useCallback(() => {
    if (currentFile) {
      fetchFields(currentFile, getFormFillFileId(currentFile) ?? undefined);
    }
  }, [currentFile, fetchFields]);

  const handleValueChange = useCallback(
    (fieldName: string, value: string) => {
      setValue(fieldName, value);
    },
    [setValue],
  );

  const handleFieldClick = useCallback(
    (fieldName: string, pageIndex?: number) => {
      setActiveField(fieldName);
      if (pageIndex !== undefined) {
        scrollActions.scrollToPage(pageIndex + 1);
      }
    },
    [setActiveField, scrollActions],
  );

  // Progress tracking
  const fillableFields = useMemo(() => {
    return formState.fields.filter(
      (f) => f.type !== "button" && f.type !== "signature",
    );
  }, [formState.fields]);

  // Memoize fillable fields grouped by page (signatures/buttons excluded)
  const { sortedPages, fieldsByPage } = useMemo(() => {
    const byPage = new Map<number, FormField[]>();
    for (const field of fillableFields) {
      const pageIndex =
        field.widgets && field.widgets.length > 0
          ? field.widgets[0].pageIndex
          : 0;
      if (!byPage.has(pageIndex)) {
        byPage.set(pageIndex, []);
      }
      byPage.get(pageIndex)!.push(field);
    }
    const pages = Array.from(byPage.keys()).sort((a, b) => a - b);
    return { sortedPages: pages, fieldsByPage: byPage };
  }, [fillableFields]);

  const fillableCount = fillableFields.length;

  const filledCount = useMemo(() => {
    return fillableFields.filter((f) => {
      const v = allValues[f.name];
      return v && v !== "Off" && v.trim() !== "";
    }).length;
  }, [fillableFields, allValues]);

  const requiredFields = useMemo(() => {
    return fillableFields.filter((f) => f.required);
  }, [fillableFields]);

  const requiredCount = requiredFields.length;

  const filledRequiredCount = useMemo(() => {
    return requiredFields.filter((f) => {
      const v = allValues[f.name];
      return v && v !== "Off" && v.trim() !== "";
    }).length;
  }, [requiredFields, allValues]);

  if (!isActive) return null;
  if (viewedFile && pdfAccess && editingLocked) {
    return (
      <Stack gap="sm" p="sm">
        {createToolSteps().createFilesStep({ selectedFiles: [] })}
      </Stack>
    );
  }
  if (viewedFile && !currentFile) {
    return (
      <div className={styles.root}>
        <Text size="sm" role="status">
          {t("loading", "Loading...")}
        </Text>
      </div>
    );
  }

  const changeCount =
    pendingFields.length +
    deletedFieldNames.length +
    Object.keys(modifiedFields).filter(
      (name) => !deletedFieldNames.includes(name),
    ).length;

  return (
    <div className={styles.root} inert={saving}>
      <UnsavedChangesDialog
        opened={pendingMode !== null}
        saving={saving}
        onKeepWorking={() => {
          if (!savingRef.current) setPendingMode(null);
        }}
        onDiscard={discardAndSwitch}
        onSave={applyAndSwitch}
      />

      <div className={styles.modeTabs}>
        <SegmentedControl
          value={mode}
          onChange={(val) => requestMode(val)}
          options={modeOptions}
          fullWidth
          size="xs"
          ariaLabel={t("formFill.mode.label", "Form editor mode")}
        />
      </div>

      {saveError && (
        <Alert color="red" variant="light" p="xs" radius="sm">
          <Text size="xs">{saveError}</Text>
        </Alert>
      )}
      {mode === "prepare" && formState.loading && (
        <Text size="xs">
          {t("formFill.analyzingFields", "Analysing form fields...")}
        </Text>
      )}
      {mode === "prepare" && formState.error && (
        <Alert color="red">{formState.error}</Alert>
      )}

      {mode === "prepare" && (
        <FormFieldPreparePanel
          currentFile={currentFile}
          onSave={handleSave}
          saving={saving}
          changeCount={changeCount}
        />
      )}

      {/* ---- Fill Form content ---- */}
      {mode === "fill" && (
        <>
          {/* Header / controls */}
          <div className={styles.header}>
            {/* Loading state */}
            {formState.loading && (
              <>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "0.5rem",
                  }}
                >
                  <Loader size={14} />
                  <Text size="xs" c="dimmed">
                    {t("formFill.analyzingFields", "Analysing form fields...")}
                  </Text>
                </div>
                <Skeleton height={48} radius="sm" />
                <Skeleton height={48} radius="sm" />
              </>
            )}

            {/* Error state */}
            {formState.error && (
              <Alert
                icon={<Icon name="triangle-alert" size={16} />}
                color="red"
                variant="light"
                p="xs"
                radius="sm"
              >
                <Text size="xs">{formState.error}</Text>
              </Alert>
            )}

            {/* Ready state with fields */}
            {!formState.loading && formState.fields.length > 0 && (
              <>
                {/* Progress bar */}
                <div>
                  <div className={styles.progressRow}>
                    <span className={styles.progressLabel}>
                      {filledCount} / {fillableCount}{" "}
                      {t("formFill.filled", "filled")}
                      {requiredCount > 0 && (
                        <span style={{ marginLeft: "0.5rem", opacity: 0.7 }}>
                          ({filledRequiredCount}/{requiredCount}{" "}
                          {t("formFill.requiredAbbreviation", "req")}.)
                        </span>
                      )}
                    </span>
                    <span className={styles.progressLabel}>
                      {fillableCount > 0
                        ? Math.round((filledCount / fillableCount) * 100)
                        : 0}
                      %
                    </span>
                  </div>
                  <Progress
                    value={
                      fillableCount > 0
                        ? (filledCount / fillableCount) * 100
                        : 0
                    }
                    size={6}
                    radius="xl"
                    color={
                      filledRequiredCount === requiredCount ? "teal" : "blue"
                    }
                    mt={4}
                  />
                </div>

                {/* Flatten toggle */}
                <Switch
                  label={t(
                    "formFill.flattenAfterFilling",
                    "Flatten after filling",
                  )}
                  checked={flatten}
                  onChange={(e) => setFlatten(e.currentTarget.checked)}
                  size="xs"
                  styles={{
                    label: { fontSize: "0.75rem", cursor: "pointer" },
                  }}
                />

                {/* Action buttons */}
                <div className={styles.actionBar}>
                  <div className={styles.primaryActions}>
                    <Button
                      leftSection={<Icon name="save" size={14} />}
                      size="sm"
                      onClick={handleSave}
                      loading={saving}
                      disabled={
                        formState.loading ||
                        (!formState.isDirty && !flattenChanged)
                      }
                    >
                      {t("formFill.save", "Save")}
                    </Button>

                    <Tooltip
                      label={t("formFill.rescanFields", "Re-scan fields")}
                      withArrow
                      position="bottom"
                    >
                      <ActionIcon
                        variant="secondary"
                        size="md"
                        onClick={handleRefresh}
                        aria-label={t(
                          "formFill.rescanFormFields",
                          "Re-scan form fields",
                        )}
                      >
                        <Icon name="refresh-cw" size={16} />
                      </ActionIcon>
                    </Tooltip>
                  </div>
                </div>

                {/* Error message */}
              </>
            )}

            {/* Empty state */}
            {!formState.loading &&
              formState.fields.length === 0 &&
              !formState.error && (
                <div className={styles.emptyState}>
                  <Icon
                    name="file-text"
                    size="2.5rem"
                    className={styles.emptyStateIcon}
                  />
                  <span className={styles.emptyStateText}>
                    {t(
                      "formFill.noFields",
                      "No fillable form fields found in this PDF.",
                    )}
                  </span>
                </div>
              )}
          </div>

          {/* ---- Scrollable field list ---- */}
          {!formState.loading && formState.fields.length > 0 && (
            <ScrollArea className={styles.fieldList}>
              <div className={styles.fieldListInner}>
                {sortedPages.map((pageIdx, i) => (
                  <React.Fragment key={pageIdx}>
                    <div
                      className={styles.pageDivider}
                      style={i === 0 ? { marginTop: 0 } : undefined}
                    >
                      <Text className={styles.pageDividerLabel}>
                        {t("page", "Page")} {pageIdx + 1}
                      </Text>
                    </div>

                    {fieldsByPage.get(pageIdx)!.map((field) => {
                      const isFieldActive =
                        formState.activeFieldName === field.name;
                      const hasError = !!validationErrors[field.name];
                      const pageIndex =
                        field.widgets && field.widgets.length > 0
                          ? field.widgets[0].pageIndex
                          : undefined;

                      return (
                        <div
                          key={field.name}
                          ref={isFieldActive ? activeFieldRef : undefined}
                          className={`${styles.fieldCard} ${
                            isFieldActive ? styles.fieldCardActive : ""
                          } ${hasError ? styles.fieldCardError : ""} ${privateContentClassName}`}
                          onClick={() =>
                            handleFieldClick(field.name, pageIndex)
                          }
                        >
                          <div className={styles.fieldHeader}>
                            <span
                              className={styles.fieldTypeIcon}
                              style={{
                                color: `var(--mantine-color-${FIELD_TYPE_COLOR[field.type]}-6)`,
                              }}
                            >
                              <Icon
                                name={FIELD_TYPE_ICON[field.type]}
                                size={14}
                              />
                            </span>
                            <span className={styles.fieldName}>
                              {field.label || field.name}
                            </span>
                            {field.required && (
                              <span className={styles.fieldRequired}>
                                {t("formFill.requiredAbbreviation", "req")}
                              </span>
                            )}
                          </div>

                          {field.type !== "button" &&
                            field.type !== "signature" && (
                              <div className={styles.fieldInputWrap}>
                                <FieldInput
                                  field={field}
                                  onValueChange={handleValueChange}
                                />
                              </div>
                            )}

                          {hasError && (
                            <div className={styles.fieldError}>
                              {validationErrors[field.name]}
                            </div>
                          )}

                          {field.tooltip && (
                            <div className={styles.fieldHint}>
                              {field.tooltip}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </React.Fragment>
                ))}
              </div>
            </ScrollArea>
          )}

          {/* ---- Status bar ---- */}
          {!formState.loading && formState.fields.length > 0 && (
            <div className={styles.statusBar}>
              <span>
                {(formState.isDirty || flattenChanged) && (
                  <span className={styles.unsavedDot} />
                )}
                {saving
                  ? t("formFill.saving", "Saving...")
                  : formState.isDirty || flattenChanged
                    ? t("formFill.unsavedChanges", "Unsaved changes")
                    : t("formFill.allSaved", "All saved")}
              </span>
              <span>{t("formFill.saveShortcut", "{{shortcut}} to save", { shortcut: modShortcut("S") })}</span>
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default FormFill;
