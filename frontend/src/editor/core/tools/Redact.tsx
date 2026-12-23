import { useTranslation } from "react-i18next";
import { useEffect } from "react";
import { createToolFlow } from "@editor/components/tools/shared/createToolFlow";
import { BaseToolProps, ToolComponent } from "@editor/types/tool";
import { useRedactManualTips } from "@editor/components/tooltips/useRedactTips";
import ManualRedactionControls from "@editor/components/tools/redact/ManualRedactionControls";
import { useNavigationActions } from "@editor/contexts/NavigationContext";
import { useRedaction } from "@editor/contexts/RedactionContext";
import { useFileState } from "@editor/contexts/file/fileHooks";
import { useViewScopedFiles } from "@editor/hooks/tools/shared/useViewScopedFiles";
import {
  getPdfAccess,
  signedPdfEditsBlocked,
} from "@editor/services/pdfAccessService";

/**
 * Redaction is done in the viewer (EmbedPDF): this panel only holds its controls and
 * opens the viewer, so it has no operation of its own to run or review.
 */
const Redact = (_props: BaseToolProps) => {
  const { t } = useTranslation();
  const { actions: navActions } = useNavigationActions();
  const { setRedactionConfig, setRedactionMode, deactivateRedact } =
    useRedaction();
  const { state: fileState } = useFileState();
  const hasAnyFiles = fileState.files.ids.length > 0;
  const scopedFiles = useViewScopedFiles();
  const signedEditsBlocked = scopedFiles.some((file) =>
    signedPdfEditsBlocked(getPdfAccess(file)),
  );
  const manualTips = useRedactManualTips();

  useEffect(() => {
    if (!hasAnyFiles) return;
    setRedactionConfig({ mode: "manual" });
    setRedactionMode(true);
    navActions.setWorkbench("viewer");
  }, [hasAnyFiles, navActions, setRedactionConfig, setRedactionMode]);

  useEffect(() => {
    return () => {
      setRedactionMode(false);
      deactivateRedact();
    };
  }, [setRedactionMode, deactivateRedact]);

  return createToolFlow({
    files: {
      picker: "none",
      selectedFiles: scopedFiles,
      isCollapsed: false,
    },
    steps: [
      {
        title: t("redact.manual.controlsTitle", "Manual Redaction Controls"),
        isCollapsed: false,
        onCollapsedClick: () => {},
        tooltip: manualTips,
        content: (
          <ManualRedactionControls
            disabled={!hasAnyFiles || signedEditsBlocked}
          />
        ),
      },
    ],
    review: {
      isVisible: false,
      operation: {
        files: [],
        thumbnails: [],
        isGeneratingThumbnails: false,
        downloadUrl: null,
        downloadFilename: "",
        isLoading: false,
        status: "",
        errorMessage: null,
        progress: null,
        executeOperation: async () => {},
        resetResults: () => {},
        clearError: () => {},
        cancelOperation: () => {},
        undoOperation: async () => {},
      },
      title: "",
      onFileClick: () => {},
      onUndo: () => {},
    },
  });
};

export default Redact as ToolComponent;
