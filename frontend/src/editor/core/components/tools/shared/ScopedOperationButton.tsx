import { Text, Box } from "@mantine/core";
import { useTranslation } from "react-i18next";
import {
  Button,
  type ButtonVariant,
  type ButtonAccent,
} from "@editor/ui/Button";
import OperationButton, {
  OperationButtonProps,
  operationButtonVariantMap,
  operationButtonAccentMap,
} from "@editor/components/tools/shared/OperationButton";
import { StirlingFile } from "@editor/types/fileContext";
import { useAllFiles } from "@editor/contexts/FileContext";
import { useNavigationState } from "@editor/contexts/NavigationContext";

export interface ScopedOperationButtonProps extends OperationButtonProps {
  selectedFiles: StirlingFile[];
  disableScopeHints?: boolean;
}

/**
 * Wraps OperationButton with scope-aware button text.
 *
 * - Running on N>1 files: appends "(N files)" to button text.
 * - Viewer mode, running on one of several open files: appends "(this file)".
 * - All other cases: no change to button text or layout.
 */
export function ScopedOperationButton({
  selectedFiles,
  disableScopeHints,
  ...props
}: ScopedOperationButtonProps) {
  const { t } = useTranslation();
  const { workbench } = useNavigationState();
  const { files: allFiles, fileIds } = useAllFiles();

  // Disable until all files are hydrated — running early would silently skip unloaded files.
  const isFilesHydrating = fileIds.length > allFiles.length;
  const effectiveDisabledReason =
    isFilesHydrating && props.disabledReason !== "endpointUnavailable"
      ? "filesLoading"
      : props.disabledReason;

  const isViewerMode = workbench === "viewer";
  const hasMultipleFilesLoaded = allFiles.length > 1;
  const baseText = props.submitText ?? t("submit", "Submit");

  const disabledForViewerMode = props.disabledReason === "viewerMode";

  let scopedText = baseText;
  if (!disableScopeHints && !disabledForViewerMode) {
    if (selectedFiles.length > 1) {
      scopedText = `${baseText} (${selectedFiles.length} ${t("tool.scopeFiles", "files")})`;
    } else if (isViewerMode && hasMultipleFilesLoaded) {
      scopedText = `${baseText} (${t("tool.scopeThisFile", "this file")})`;
    }
  }

  const pendingCount = fileIds.length - allFiles.length;
  const isBulkLoading = pendingCount > 1;
  const loadProgress = isBulkLoading
    ? (allFiles.length / fileIds.length) * 100
    : 0;

  const loadingVariant: ButtonVariant =
    operationButtonVariantMap[props.variant ?? "filled"] ?? "primary";
  const loadingAccent: ButtonAccent =
    operationButtonAccentMap[props.color ?? "blue"] ?? "default";

  return (
    <>
      {isFilesHydrating ? (
        <Box mx="md" mt="md">
          <Button
            fullWidth
            disabled
            loading={!isBulkLoading}
            variant={loadingVariant}
            accent={loadingAccent}
            style={{
              position: "relative",
              overflow: "hidden",
              minHeight: "2.5rem",
              pointerEvents: "none",
            }}
          >
            {isBulkLoading && (
              <>
                <Box
                  style={{
                    position: "absolute",
                    inset: 0,
                    width: `${loadProgress}%`,
                    backgroundColor: "rgba(255,255,255,0.15)",
                    transition: "width 0.3s ease",
                    borderRadius: "inherit",
                  }}
                />
                <Text size="sm" style={{ position: "relative" }}>
                  {t(
                    "tool.filesLoadingProgress",
                    "{{loaded}} / {{total}} files loading...",
                    {
                      loaded: allFiles.length,
                      total: fileIds.length,
                    },
                  )}
                </Text>
              </>
            )}
          </Button>
        </Box>
      ) : (
        <OperationButton
          {...props}
          submitText={scopedText}
          disabledReason={effectiveDisabledReason}
        />
      )}
    </>
  );
}
