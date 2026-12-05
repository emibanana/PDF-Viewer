/**
 * Form Editor tool panel. Fill mode only: creating and modifying fields needs the pdf-lib
 * field writer and is not offered until that exists.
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
import {
  formValuesToCsv,
  formValuesToJson,
  formValuesToXlsx,
} from "@editor/tools/formFill/formExport";
import { assertFilesNotBlocked } from "@editor/services/policyFileGuard";
import { dispatchFormApply } from "@editor/tools/formFill/formFillEvents";
import { privateContentClassName } from "@editor/components/shared/privateContentClassName";
import styles from "@editor/tools/formFill/FormFill.module.css";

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
    discardValues,
    saving,
    setSaving,
  } = useFormFill();

  const allValues = useAllFormValues();
  const { validationErrors } = formState;

  const { scrollActions, activeFileId } = useViewer();

  const [flatten, setFlatten] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const flattenChanged = flatten;

  const savingRef = useRef(false);

  const downloadBlob = useCallback((blob: Blob, extension: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `form-data-${new Date().getTime()}.${extension}`;
    a.click();
    // Delay revocation so the browser has time to start the download
    setTimeout(() => URL.revokeObjectURL(url), 250);
  }, []);
  const activeFieldRef = useRef<HTMLDivElement>(null);
  useFieldShortcuts();

  const isDirtyRef = useRef(formState.isDirty);
  isDirtyRef.current = formState.isDirty || flatten;

  // Values typed but never applied are lost on navigation, so the app's existing
  // leave-warning needs to hear about them the way other tools report theirs.
  useEffect(() => {
    const checker = () => isDirtyRef.current || savingRef.current;
    registerUnsavedChangesChecker(checker);
    return () => unregisterUnsavedChangesChecker(checker);
  }, [registerUnsavedChangesChecker, unregisterUnsavedChangesChecker]);

  // requestNavigation gates on this flag rather than on the checker above.
  useEffect(() => {
    setHasUnsavedChanges(formState.isDirty || flatten || saving);
  }, [formState.isDirty, flatten, saving, setHasUnsavedChanges]);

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

  const { fields } = formState;
  const handleExtractJson = useCallback(() => {
    downloadBlob(formValuesToJson(fields, allValues), "json");
  }, [fields, allValues, downloadBlob]);

  const handleExtractCsv = useCallback(() => {
    downloadBlob(formValuesToCsv(fields, allValues), "csv");
  }, [fields, allValues, downloadBlob]);

  const handleExtractXlsx = useCallback(async () => {
    setExtracting(true);
    try {
      downloadBlob(await formValuesToXlsx(fields, allValues), "xlsx");
    } catch (err) {
      console.error("[FormFill] XLSX export failed:", err);
      setSaveError(t("formFill.extractXlsxError", "Failed to extract XLSX"));
    } finally {
      setExtracting(false);
    }
  }, [fields, allValues, downloadBlob, t]);

  const isActive = selectedTool === "formFill";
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
    if (!validateForm()) {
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
      await applyFormChanges(await submitForm(currentFile, flatten));
      setFlatten(false);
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
    validateForm,
    t,
    setSaving,
    submitForm,
    flatten,
  ]);

  const discardCurrentDraft = useCallback(() => {
    discardValues();
    setFlatten(false);
    setSaveError(null);
  }, [discardValues]);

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

  // Data loss prevention: warn on beforeunload if dirty
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (formState.isDirty || flatten || saving) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [formState.isDirty, flatten, saving]);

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

  return (
    <div className={styles.root} inert={saving}>
      {saveError && (
        <Alert color="red" variant="light" p="xs" radius="sm">
          <Text size="xs">{saveError}</Text>
        </Alert>
      )}
      {/* ---- Fill Form content ---- */}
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
                    fillableCount > 0 ? (filledCount / fillableCount) * 100 : 0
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

                <div className={styles.secondaryActions}>
                  <Button
                    variant="secondary"
                    leftSection={<Icon name="download" size={14} />}
                    loading={extracting}
                    onClick={handleExtractJson}
                    size="sm"
                  >
                    JSON
                  </Button>

                  <Button
                    variant="secondary"
                    leftSection={<Icon name="download" size={14} />}
                    loading={extracting}
                    onClick={handleExtractCsv}
                    size="sm"
                  >
                    CSV
                  </Button>

                  <Button
                    variant="secondary"
                    leftSection={<Icon name="download" size={14} />}
                    loading={extracting}
                    onClick={handleExtractXlsx}
                    size="sm"
                  >
                    XLSX
                  </Button>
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
                        onClick={() => handleFieldClick(field.name, pageIndex)}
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
            <span>{t("formFill.saveShortcut", "Ctrl+S to save")}</span>
          </div>
        )}
      </>
    </div>
  );
};

export default FormFill;
