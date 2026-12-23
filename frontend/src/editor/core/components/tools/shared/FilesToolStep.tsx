import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import FileStatusIndicator from "@editor/components/tools/shared/FileStatusIndicator";
import { PrivateContent } from "@editor/components/shared/PrivateContent";
import { Checkbox } from "@editor/ui/Checkbox";
import { useAllFiles } from "@editor/contexts/FileContext";
import { useFilesModalContext } from "@editor/contexts/FilesModalContext";
import { useNavigationState } from "@editor/contexts/NavigationContext";
import { useViewer } from "@editor/contexts/ViewerContext";
import type { FileId, StirlingFile } from "@editor/types/fileContext";
import {
  resetToolFiles,
  setToggledToolFiles,
  toggleToolFile,
  useToolFiles,
  type ToolFileScope,
} from "@editor/hooks/tools/shared/useToolFiles";
import { useFileHandler } from "@editor/hooks/useFileHandler";
import { usePdfAccess } from "@editor/hooks/usePdfAccess";
import {
  getPdfAccess,
  signedPdfEditsBlocked,
} from "@editor/services/pdfAccessService";
import { holdViewerJump } from "@editor/services/viewerJumpHold";
import "@editor/components/tools/shared/FilesToolStep.css";

export interface FilesToolStepProps {
  selectedFiles: StirlingFile[];
  isCollapsed?: boolean;
  minFiles?: number;
  showUnavailableFiles?: boolean;
  /** Which files the user can choose between; `none` for a tool tied to the page on screen. */
  picker?: ToolFileScope | "none";
}

/** Adds files from disk and ticks them, leaving the viewer on the file it shows. */
function useAddToolFiles(scope: ToolFileScope) {
  const { openFilesModal } = useFilesModalContext();
  const { addFiles } = useFileHandler();
  return () =>
    openFilesModal({
      supportedFormats: ["pdf"],
      customHandler: async (files) => {
        const releaseViewer = holdViewerJump();
        try {
          const added = await addFiles(files, { selectFiles: false });
          if (scope === "viewed")
            for (const file of added) toggleToolFile(file.fileId);
        } finally {
          releaseViewer();
        }
      },
    });
}

function ToolFilePicker({ scope }: { scope: ToolFileScope }) {
  const { t } = useTranslation();
  const { fileStubs } = useAllFiles();
  const { activeFileId } = useViewer();
  const ticked = new Set<FileId>(
    useToolFiles(scope).map((file) => file.fileId),
  );
  const addToolFiles = useAddToolFiles(scope);
  const allTicked = fileStubs.every((stub) => ticked.has(stub.id));
  const others = fileStubs
    .map((stub) => stub.id)
    .filter((id) => id !== activeFileId);
  const tickAll = () =>
    setToggledToolFiles((scope === "viewed") === allTicked ? [] : others);

  return (
    <div className="tool-files" data-testid="tool-file-picker">
      <div className="tool-files__header">
        <span>
          {t("files.applyTo", "Apply to {{count}} of {{total}} open files", {
            count: ticked.size,
            total: fileStubs.length,
          })}
        </span>
        <button type="button" className="tool-files__link" onClick={tickAll}>
          {allTicked
            ? t("files.onlyViewed", "Only this file")
            : t("files.selectAll", "Select all")}
        </button>
      </div>
      <ul className="tool-files__list">
        {fileStubs.map((stub) => {
          const viewed = stub.id === activeFileId;
          return (
            <li key={stub.id} className="tool-files__row" title={stub.name}>
              <Checkbox
                checked={ticked.has(stub.id)}
                // The viewer shows the result, so the file on screen is always in.
                disabled={viewed && scope === "viewed"}
                onChange={() => toggleToolFile(stub.id)}
                label={<PrivateContent>{stub.name}</PrivateContent>}
              />
              {viewed && (
                <span className="tool-files__viewed">
                  {t("files.onScreen", "on screen")}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <button
        type="button"
        className="tool-files__link"
        onClick={() => void addToolFiles()}
      >
        {t("files.addFiles", "Add files")}
      </button>
    </div>
  );
}

function ApplyToMoreLink() {
  const { t } = useTranslation();
  const addToolFiles = useAddToolFiles("viewed");
  return (
    <div className="tool-files">
      <button
        type="button"
        className="tool-files__link"
        onClick={() => void addToolFiles()}
      >
        {t("files.applyToMore", "Apply to more files…")}
      </button>
    </div>
  );
}

/**
 * The files a tool will process. With one file open it is the one on screen and
 * needs no telling, so only the way to add more shows; with several, a list to
 * tick. Also asks for files while there are too few, and names those the tool
 * cannot take.
 */
export function FilesToolStep({
  selectedFiles,
  isCollapsed = false,
  minFiles = 1,
  showUnavailableFiles = true,
  picker = "viewed",
}: FilesToolStepProps) {
  usePdfAccess(undefined);
  const { fileStubs } = useAllFiles();
  const { workbench } = useNavigationState();
  const candidates = useToolFiles(picker === "all" ? "all" : "viewed");
  useEffect(() => resetToolFiles, []);

  if (isCollapsed) return null;

  const candidateIds = new Set(candidates.map((file) => file.fileId));
  const selectedIds = new Set(selectedFiles.map((file) => file.fileId));
  const unavailableFiles = showUnavailableFiles
    ? fileStubs.filter((file) => {
        const access = getPdfAccess(file.id);
        return (
          candidateIds.has(file.id) &&
          !selectedIds.has(file.id) &&
          ((file.processedFile?.isEncrypted && access) ||
            signedPdfEditsBlocked(access))
        );
      })
    : [];
  const choosing =
    picker !== "none" &&
    fileStubs.length > 1 &&
    (picker === "all" || workbench === "viewer");
  const needsFiles = selectedFiles.length < minFiles;

  return (
    <>
      {choosing && <ToolFilePicker scope={picker} />}
      {(needsFiles || unavailableFiles.length > 0) && (
        <div className="tool-files">
          <FileStatusIndicator
            // Choosing already offers every way to reach the minimum.
            needsFiles={needsFiles && !choosing}
            minFiles={minFiles}
            unavailableFiles={unavailableFiles}
          />
        </div>
      )}
      {picker === "viewed" &&
        !choosing &&
        !needsFiles &&
        workbench === "viewer" && <ApplyToMoreLink />}
    </>
  );
}
