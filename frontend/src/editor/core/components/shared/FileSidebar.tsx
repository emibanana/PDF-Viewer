import React, {
  useState,
  useCallback,
  useMemo,
  useRef,
  useEffect,
  forwardRef,
  type RefCallback,
} from "react";
import { Loader, Menu, Tooltip } from "@mantine/core";
import { useCreatePdfMenu } from "@editor/components/createPdf/useCreatePdfMenu";
import {
  CreatePdfMenuItems,
  RichMenuItem,
} from "@editor/components/createPdf/CreatePdfMenuItems";
import { useNavigate } from "react-router-dom";
import { useStableCallback } from "@editor/hooks/useStableCallback";
import { ActionIcon } from "@editor/ui/ActionIcon";
import { NavSurface } from "@editor/ui/NavSurface";
import { Button } from "@editor/ui/Button";
import { Icon, type IconName } from "@editor/ui/Icon";
import { useTranslation } from "react-i18next";
import { useFileState, useFileActions } from "@editor/contexts/file/fileHooks";
import { useAppConfig } from "@editor/contexts/AppConfigContext";
import {
  useCloudFilePickers,
  type CloudFilePicker,
} from "@editor/hooks/useCloudFilePickers";
import {
  useNavigationState,
  useNavigationActions,
  useNavigationGuard,
} from "@editor/contexts/NavigationContext";
import { useViewer } from "@editor/contexts/ViewerContext";
import { useFileHandler } from "@editor/hooks/useFileHandler";
import { openFilesFromDisk } from "@editor/services/openFilesFromDisk";
import { useAccountIdentity } from "@editor/hooks/useAccountIdentity";
import { useFreeCreditsSummary } from "@editor/hooks/useFreeCreditsSummary";
import { useOpenPlan } from "@editor/hooks/useOpenPlan";
import { NavFooter } from "@editor/components/shared/navFooter/NavFooter";
import {
  useIndexedDB,
  useIndexedDBRevision,
} from "@editor/contexts/IndexedDBContext";
import { SidebarHeader } from "@editor/components/shared/SidebarHeader";
import type { StirlingFileStub } from "@editor/types/fileContext";
import type { FileId } from "@editor/types/file";
import { FileItem } from "@editor/components/shared/FileSidebarFileItem";
import { useLabelName } from "@editor/data/labelDisplay";
import { useClassificationEnabled } from "@editor/hooks/useClassificationEnabled";
import {
  FileSidebarGroupControls,
  useFileSidebarGroups,
  type FileSidebarGroup,
} from "@editor/components/shared/fileSidebarGrouping";
import BulkUploadToServerModal from "@editor/components/shared/BulkUploadToServerModal";
import { getFileOrigin } from "@editor/components/filesPage/fileOrigin";
import { VersionHistoryModal } from "@editor/components/filesPage/VersionHistoryModal";
import { DeleteFilesDialog } from "@editor/components/filesPage/DeleteFilesDialog";
import { ClearRecentsDialog } from "@editor/components/shared/ClearRecentsDialog";
import { RenameFileDialog } from "@editor/components/shared/RenameFileDialog";
import { AddFromRecentModal } from "@editor/components/shared/AddFromRecentModal";
import { duplicateStoredFile } from "@editor/utils/duplicateFile";
import { SidebarChecklistSlot } from "@editor/components/shared/SidebarChecklistSlot";
import { SidebarChat } from "@editor/components/chat/SidebarChat";
import {
  deleteServerFile,
  type DeleteScope,
} from "@editor/services/serverStorageDelete";
import { fileStorage, onRecordUnreadable } from "@editor/services/fileStorage";
import { renameStoredFile } from "@editor/services/renameStoredFile";
import { downloadFileWithPolicy } from "@editor/services/exportWithPolicy";
import { useOpenInNewWindow } from "@editor/extensions/openInNewWindow";
import { openSuperSearch } from "@editor/components/shared/superSearch/openSuperSearch";
import { alert } from "@editor/components/toast";
import { useBulkAddProgress } from "@editor/services/bulkAddProgress";
import { useIsScrolled } from "@editor/hooks/useIsScrolled";
import { usePolicyFileBadges } from "@editor/hooks/usePolicyFileBadges";
import { useCoalescedCallback } from "@editor/hooks/useCoalescedCallback";
import { useToolEligibleFileIds } from "@editor/contexts/ToolFileEligibilityContext";
import { useWorkbenchFileDrop } from "@editor/components/layout/useWorkbenchFileDrop";
import { useDamagedFileRepair } from "@editor/contexts/DamagedFileRepairContext";
import "@editor/components/shared/FileSidebar.css";
import {
  CONNECTED_ACCOUNTS_SETTINGS_PATH,
  useOneDriveSave,
} from "@editor/hooks/useOneDriveSave";
import { hasUnsavedCloudChanges } from "@editor/services/oneDriveSave";

// Shared with the processor sidebar via tokens, so the two cannot drift.
const SIDEBAR_WIDTH = "var(--sidebar-w)";

// Stable empty props for rows without policies, so the memoized
// FileItem isn't re-rendered by a fresh `?? []` identity on every list render.
const NO_POLICIES: never[] = [];

/** Show pre-dispatch progress only for large drops; small imports finish before it paints. */
const BULK_ADD_INDICATOR_MIN = 8;

export interface FileSidebarProps {
  onOpenSettings?: () => void;
  /** The quick nav rail owns the account control, so the footer drops its own row. */
  accountHoisted?: boolean;
  /** Override the Open-from-computer handler (e.g. upload to /files folder). */
  onUploadFiles?: (files: File[]) => void | Promise<void>;
  onPickCloudFiles?: (files: File[]) => void | Promise<void>;
  /** Embedded in another panel: just the file cards, no wordmark, actions or footer. */
  compact?: boolean;
  /** With `compact`, shows only this many of the most recent files. */
  maxFiles?: number;
  /** Action rows inserted under Open-from-computer (New folder, Refresh). A
   *  control with more than one destination renders itself instead. */
  extraActions?: Array<{
    icon: React.ReactNode;
    label: string;
    onClick: () => void;
    disabled?: boolean;
    disabledTooltip?: string;
    testId?: string;
    render?: () => React.ReactNode;
  }>;
}

/** Isolates per-file progress updates from the sidebar's file-list renders. */
function BulkAddProgressRow() {
  const { t } = useTranslation();
  const bulkAdd = useBulkAddProgress();
  if (bulkAdd.total < BULK_ADD_INDICATOR_MIN || bulkAdd.done >= bulkAdd.total) {
    return null;
  }
  return (
    <div className="file-sidebar-bulk-add" role="status" aria-live="polite">
      <div className="file-sidebar-bulk-add-label">
        <span>{t("fileSidebar.addingFiles", "Adding files…")}</span>
        <span className="file-sidebar-bulk-add-count">
          {bulkAdd.done}/{bulkAdd.total}
        </span>
      </div>
      <div className="file-sidebar-bulk-add-track">
        <div
          className="file-sidebar-bulk-add-bar"
          style={{
            width: `${Math.round((bulkAdd.done / bulkAdd.total) * 100)}%`,
          }}
        />
      </div>
    </div>
  );
}

type SidebarAction = NonNullable<FileSidebarProps["extraActions"]>[number];

function SidebarActionRow({ action }: { action: SidebarAction }) {
  if (action.render) return <>{action.render()}</>;
  const explainsDisabled = Boolean(action.disabled && action.disabledTooltip);
  return (
    <Tooltip
      label={action.disabledTooltip ?? action.label}
      position="right"
      withinPortal
      multiline={explainsDisabled}
      w={explainsDisabled ? 220 : undefined}
      // The tooltip explains why an already-labelled action is disabled.
      disabled={!explainsDisabled}
    >
      <div
        className={`file-sidebar-action-row${action.disabled ? " disabled" : ""}`}
        data-testid={action.testId}
        onClick={() => {
          if (action.disabled) return;
          action.onClick();
        }}
        role="button"
        tabIndex={action.disabled ? -1 : 0}
        aria-disabled={action.disabled}
        aria-label={action.label}
        onKeyDown={(e) => {
          if (action.disabled) return;
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            action.onClick();
          }
        }}
      >
        <span className="file-sidebar-action-icon">{action.icon}</span>
        <span className="file-sidebar-action-label sidebar-content-fade">
          {action.label}
        </span>
      </div>
    </Tooltip>
  );
}

function ClearRecentsButton({
  onClick,
  className,
}: {
  onClick: () => void;
  className?: string;
}) {
  const { t } = useTranslation();
  return (
    <ActionIcon
      variant="quiet"
      className={`file-sidebar-section-btn${className ? ` ${className}` : ""}`}
      onClick={onClick}
      title={t("fileSidebar.clearRecents.button", "Clear recents")}
      aria-label={t("fileSidebar.clearRecents.button", "Clear recents")}
      data-testid="file-sidebar-clear-recents"
    >
      <Icon name="trash" size={"1rem"} />
    </ActionIcon>
  );
}

interface LibraryHeaderProps {
  stubs: StirlingFileStub[];
  scrolled: boolean;
  cloudPickers: CloudFilePicker[];
  onCloudPick: (picker: CloudFilePicker) => void;
  onAddFiles: () => void;
  /** Set only for a flat list; a grouped list carries it on its Recent group. */
  onClearRecents?: () => void;
}

function LibraryHeader({
  stubs,
  scrolled,
  cloudPickers,
  onCloudPick,
  onAddFiles,
  onClearRecents,
}: LibraryHeaderProps) {
  const { t } = useTranslation();
  const createPdf = useCreatePdfMenu();
  return (
    <div
      className="file-sidebar-section-header"
      data-scrolled={scrolled || undefined}
    >
      <span className="file-sidebar-section-label">
        {t("fileSidebar.library", "PDF Library")}
      </span>
      <FileSidebarGroupControls stubs={stubs} />
      <ActionIcon
        variant="quiet"
        className="file-sidebar-section-btn file-sidebar-section-btn-search"
        onClick={() => openSuperSearch(["files"])}
        title={t("fileSidebar.searchFiles", "Search files")}
        aria-label={t("fileSidebar.searchFiles", "Search files")}
        data-testid="file-sidebar-search"
      >
        <Icon name="search" size={"1rem"} />
      </ActionIcon>
      {onClearRecents && <ClearRecentsButton onClick={onClearRecents} />}
      <Menu position="bottom-end" withinPortal shadow="md" width={300}>
        <Menu.Target>
          <ActionIcon
            variant="quiet"
            className="file-sidebar-section-btn file-sidebar-section-btn-add"
            data-testid="pdf-library-add-files"
            loading={createPdf.busyLabel !== null}
            title={t("fileSidebar.addFiles", "Add files")}
            aria-label={t("fileSidebar.addFiles", "Add files")}
          >
            <Icon name="plus" size={"1rem"} />
          </ActionIcon>
        </Menu.Target>
        <Menu.Dropdown>
          <Menu.Label>{t("fileSidebar.addFiles", "Add files")}</Menu.Label>
          <RichMenuItem
            icon={<Icon name="file-up" size={16} />}
            label={t("fileSidebar.openFromComputer", "Open from computer")}
            onClick={onAddFiles}
            testId="pdf-library-add-from-computer"
          />
          {cloudPickers.map((picker) => (
            <RichMenuItem
              key={picker.id}
              icon={<Icon name={picker.icon} size={16} />}
              label={picker.actionLabel}
              onClick={() => onCloudPick(picker)}
              testId={picker.testId}
            />
          ))}
          <Menu.Divider />
          <Menu.Label>{t("createPdf.button", "Create PDF")}</Menu.Label>
          <CreatePdfMenuItems items={createPdf.items} />
        </Menu.Dropdown>
      </Menu>
      {createPdf.dialogs}
    </div>
  );
}

interface FileGroupSymbolProps {
  icon?: IconName;
  color?: string;
  isOpen: boolean;
}

function FileGroupSymbol({ icon, color, isOpen }: FileGroupSymbolProps) {
  return (
    <span
      className="file-sidebar-group-symbol"
      data-has-icon={!!icon}
      aria-hidden="true"
    >
      {icon && (
        <Icon
          name={icon}
          size="1.05rem"
          className="file-sidebar-group-icon"
          style={color ? { color } : undefined}
        />
      )}
      <Icon
        name={isOpen ? "chevron-down" : "chevron-right"}
        size="1.1rem"
        className="file-sidebar-group-disclosure"
      />
    </span>
  );
}

type RenderFileRow = (stub: StirlingFileStub) => React.ReactNode;

interface FileGroupProps {
  group: FileSidebarGroup;
  isOpen: boolean;
  onToggle: () => void;
  renderFileRow: RenderFileRow;
  /** A control beside the header; the header is itself a button, so it can't nest. */
  action?: React.ReactNode;
}

function FileGroup({
  group,
  isOpen,
  onToggle,
  renderFileRow,
  action,
}: FileGroupProps) {
  return (
    <div className="file-sidebar-group">
      <div className="file-sidebar-group-header-row">
        <Button
          variant="quiet"
          fullWidth
          justify="between"
          className="file-sidebar-group-header"
          onClick={onToggle}
          aria-expanded={isOpen}
          leftSection={
            <FileGroupSymbol
              icon={group.icon}
              color={group.color}
              isOpen={isOpen}
            />
          }
          rightSection={
            <span className="file-sidebar-group-count">
              {group.stubs.length}
            </span>
          }
        >
          <span className="file-sidebar-group-label">{group.label}</span>
        </Button>
        {action}
      </div>
      <div className="file-sidebar-group-items">
        {isOpen && group.stubs.map(renderFileRow)}
      </div>
    </div>
  );
}

interface GroupedFileListProps {
  groups: FileSidebarGroup[];
  /** Owned by the sidebar so collapse state survives visits to the files page. */
  groupOpen: Record<string, boolean>;
  onGroupOpenChange: (id: string, open: boolean) => void;
  renderFileRow: RenderFileRow;
  /** Absent when nothing is clearable, which hides the button. */
  onClearRecents?: () => void;
}

function GroupedFileList({
  groups,
  groupOpen,
  onGroupOpenChange,
  renderFileRow,
  onClearRecents,
}: GroupedFileListProps) {
  return (
    <>
      {groups.map((group) => {
        const isOpen = groupOpen[group.id] ?? group.defaultExpanded;
        return (
          <FileGroup
            key={group.id}
            group={group}
            isOpen={isOpen}
            onToggle={() => onGroupOpenChange(group.id, !isOpen)}
            renderFileRow={renderFileRow}
            action={
              group.id === "recent" && onClearRecents ? (
                <ClearRecentsButton
                  onClick={onClearRecents}
                  className="file-sidebar-group-action"
                />
              ) : undefined
            }
          />
        );
      })}
    </>
  );
}

interface LibraryFileListProps extends Omit<GroupedFileListProps, "groups"> {
  loaded: boolean;
  stubs: StirlingFileStub[];
  groups: FileSidebarGroup[] | null;
  scrollRef: RefCallback<HTMLElement>;
}

function LibraryFileList({
  loaded,
  stubs,
  groups,
  scrollRef,
  ...grouping
}: LibraryFileListProps) {
  const { t } = useTranslation();
  if (!loaded) {
    return (
      <div className="file-sidebar-loading">
        <Loader size="sm" color="var(--c-text-subtle)" />
      </div>
    );
  }
  if (stubs.length === 0) {
    return (
      <div className="file-sidebar-empty">
        <p className="file-sidebar-empty-text">
          {t("fileSidebar.noFiles", "No files yet")}
        </p>
        <p className="file-sidebar-empty-hint">
          {t("fileSidebar.dropHint", "Open files to get started")}
        </p>
      </div>
    );
  }
  return (
    <div className="file-sidebar-file-list" ref={scrollRef}>
      {groups ? (
        <GroupedFileList groups={groups} {...grouping} />
      ) : (
        stubs.map(grouping.renderFileRow)
      )}
    </div>
  );
}

/** Stands in for the recent list in editor views, where the cards are the list. */
function AddFromRecentPrompt({
  count,
  onOpen,
}: {
  count: number;
  onOpen: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="file-sidebar-empty">
      <p className="file-sidebar-empty-hint">
        {t(
          "fileSidebar.recentPicker.hint",
          "Your open files are shown as cards.",
        )}
      </p>
      <Button
        variant="secondary"
        fullWidth
        disabled={count === 0}
        leftSection={<Icon name="clock" size="1rem" />}
        onClick={onOpen}
        data-testid="file-sidebar-add-from-recent"
      >
        {t("fileSidebar.recentPicker.open", "Add from recent files")}
      </Button>
    </div>
  );
}

interface FileLibrarySectionProps extends Omit<
  LibraryFileListProps,
  "scrollRef"
> {
  cloudPickers: CloudFilePicker[];
  onCloudPick: (picker: CloudFilePicker) => void;
  onAddFiles: () => void;
  /** Swaps the recent list for an "Add from recent files" button. */
  listHidden: boolean;
  onAddFromRecent: () => void;
}

function FileLibrarySection({
  cloudPickers,
  onCloudPick,
  onAddFiles,
  listHidden,
  onAddFromRecent,
  ...list
}: FileLibrarySectionProps) {
  const { scrolled, scrollRef } = useIsScrolled();
  return (
    <div className="file-sidebar-files-section sidebar-content-fade">
      <LibraryHeader
        stubs={list.stubs}
        scrolled={scrolled}
        cloudPickers={cloudPickers}
        onCloudPick={onCloudPick}
        onAddFiles={onAddFiles}
        onClearRecents={
          list.groups || listHidden ? undefined : list.onClearRecents
        }
      />
      <BulkAddProgressRow />
      {listHidden ? (
        <AddFromRecentPrompt
          count={list.stubs.length}
          onOpen={onAddFromRecent}
        />
      ) : (
        <LibraryFileList scrollRef={scrollRef} {...list} />
      )}
    </div>
  );
}

const FileSidebar = forwardRef<HTMLDivElement, FileSidebarProps>(
  function FileSidebar(
    {
      onOpenSettings,
      accountHoisted = false,
      onUploadFiles,
      onPickCloudFiles,
      extraActions,
      compact = false,
      maxFiles,
    },
    ref,
  ) {
    const { t } = useTranslation();
    const labelName = useLabelName();
    // Classification off (non-SaaS / AI-off) → never show the per-row label chip,
    // even if a stub carries labels from an imported PDF; keeps the row plain.
    const classificationEnabled = useClassificationEnabled();
    const nativeFileInputRef = useRef<HTMLInputElement>(null);
    // State schedules the viewer transition after the file enters the workspace.
    const [pendingViewFileId, setPendingViewFileId] = useState<string | null>(
      null,
    );

    const { config } = useAppConfig();
    const cloudPickers = useCloudFilePickers();
    const navigate = useNavigate();
    const { state } = useFileState();
    const { actions: fileActions } = useFileActions();
    const damagedRepair = useDamagedFileRepair();
    const { actions: navActions } = useNavigationActions();
    const { workbench: currentWorkbench } = useNavigationState();
    const policyFileBadges = usePolicyFileBadges();
    // The page editor lays out every open file, so an added file belongs there.
    const staysOnAdd = currentWorkbench === "pageEditor";
    const { requestNavigation } = useNavigationGuard();
    const { activeFileId, setActiveFileId } = useViewer();
    const { addFiles } = useFileHandler();
    const indexedDB = useIndexedDB();

    const { displayName, profilePictureUrl, isAnonymous } =
      useAccountIdentity();
    const credits = useFreeCreditsSummary();
    const openPlan = useOpenPlan();

    const [allFileStubs, setAllFileStubs] = useState<StirlingFileStub[]>([]);
    // Keep unreadable records so a reload can retry their bytes.
    const [lostFileIds, setLostFileIds] = useState<ReadonlySet<string>>(
      () => new Set(),
    );
    useEffect(
      () =>
        onRecordUnreadable((fileId) =>
          setLostFileIds((prev) => new Set(prev).add(fileId)),
        ),
      [],
    );
    const [stubsLoaded, setStubsLoaded] = useState(false);
    const [ingestsInFlight, setIngestsInFlight] = useState(0);
    const trackIngest = useCallback(async (ingest: () => Promise<void>) => {
      setIngestsInFlight((n) => n + 1);
      try {
        await ingest();
      } finally {
        setIngestsInFlight((n) => n - 1);
      }
    }, []);
    const [saveToServerTarget, setSaveToServerTarget] = useState<
      StirlingFileStub[] | null
    >(null);
    const [versionHistoryTarget, setVersionHistoryTarget] =
      useState<StirlingFileStub | null>(null);
    // Kebab "Delete" target when the file is on the cloud; drives the
    // local/cloud/both choice dialog. Local-only files delete immediately.
    const [deleteTarget, setDeleteTarget] = useState<StirlingFileStub | null>(
      null,
    );
    // Fixed when the dialog opens, so files added while it is up aren't cleared.
    const [clearTargets, setClearTargets] = useState<StirlingFileStub[] | null>(
      null,
    );
    const [renameTarget, setRenameTarget] = useState<StirlingFileStub | null>(
      null,
    );
    // Storage gate: only offer Save-to-cloud when the server allows it and
    // the user is signed in (guests have no cloud library).
    const storageEnabled = config?.storageEnabled === true && !isAnonymous;

    // Only the newest read may publish: coalesced refreshes overlap when a scan
    // outlasts the window, and a slow one finishing last would otherwise
    // overwrite the newer library with the state it started from.
    const stubsGenRef = useRef(0);
    const refreshStubs = useCallback(async () => {
      const gen = ++stubsGenRef.current;
      // `stubsLoaded` gates the spinner, so the `finally` below must set it on
      // every path - callers never await this, so a rejection goes nowhere.
      let stubs: StirlingFileStub[] = [];
      try {
        stubs = await indexedDB.loadLeafMetadata();
      } catch (error) {
        // Carry on with the in-memory workbench files: an unreadable library
        // should cost the user their history, not the file they're working on.
        console.error("Failed to read the file library from storage:", error);
      }
      if (gen !== stubsGenRef.current) return;

      try {
        const idbIds = new Set(stubs.map((s) => s.id as string));

        const pendingStubs = state.files.ids
          .map((id) => state.files.byId[id])
          .filter(
            (stub): stub is NonNullable<typeof stub> =>
              !!stub && stub.isLeaf !== false && !idbIds.has(stub.id as string),
          );

        const allStubs = [...stubs, ...pendingStubs];
        // During a version swap, drop the superseded IDB leaf to avoid duplicate lineage keys.
        const superseded = new Set(
          allStubs.map((s) => s.parentFileId as string | undefined),
        );
        const currentStubs = allStubs.filter(
          (s) => !superseded.has(s.id as string),
        );
        setAllFileStubs(
          currentStubs.sort(
            (a, b) => (b.lastModified ?? 0) - (a.lastModified ?? 0),
          ),
        );
      } finally {
        if (gen === stubsGenRef.current) setStubsLoaded(true);
      }
    }, [indexedDB, state.files.ids, state.files.byId]);

    const indexedDBRevision = useIndexedDBRevision();
    useCoalescedCallback(refreshStubs, indexedDBRevision);

    // The hook cancels timers but cannot cancel a started run, so unmount has to
    // invalidate it here or a late scan would publish into a gone tree.
    useEffect(() => {
      return () => {
        stubsGenRef.current++;
      };
    }, []);

    // Server copies require a deletion-scope choice; local-only files delete immediately.
    const handleSidebarDelete = useStableCallback(async (fileId: FileId) => {
      const stub = allFileStubs.find((s) => s.id === fileId);
      const hasCloud =
        !!stub &&
        typeof stub.remoteStorageId === "number" &&
        stub.remoteOwnedByCurrentUser === true;
      if (hasCloud && stub) {
        setDeleteTarget(stub);
        return;
      }
      // Its superseded versions go too - see orphanedAncestorIds.
      const orphans = await fileStorage.orphanedAncestorIds([fileId]);
      await fileActions.removeFiles([fileId, ...orphans], true);
      await refreshStubs();
    });

    const handleConfirmSidebarDelete = useStableCallback(
      async (scope: DeleteScope) => {
        const stub = deleteTarget;
        if (!stub) return;
        if (
          (scope === "cloud" || scope === "everywhere") &&
          typeof stub.remoteStorageId === "number" &&
          stub.remoteOwnedByCurrentUser === true
        ) {
          await deleteServerFile(stub.remoteStorageId);
        }
        if (scope === "device" || scope === "everywhere") {
          const orphans = await fileStorage.orphanedAncestorIds([stub.id]);
          await fileActions.removeFiles([stub.id, ...orphans], true);
        } else if (scope === "cloud") {
          // Local copy kept - drop the dead remote pointer so the cloud badge
          // clears (the sidebar doesn't reconcile with the server itself).
          const cleared = {
            remoteStorageId: undefined,
            remoteStorageUpdatedAt: undefined,
            remoteOwnedByCurrentUser: undefined,
            remoteSharedViaLink: false,
            remoteHasShareLinks: undefined,
          };
          fileActions.updateStirlingFileStub(stub.id, cleared);
          await fileStorage.updateFileMetadata(stub.id, cleared);
        }
        setDeleteTarget(null);
        await refreshStubs();
      },
    );

    const handleSaveToCloud = useStableCallback((fileId: FileId) => {
      const stub = allFileStubs.find((s) => s.id === fileId);
      if (stub) setSaveToServerTarget([stub]);
    });

    const handleVersionHistory = useStableCallback((fileId: FileId) => {
      const stub = allFileStubs.find((s) => s.id === fileId);
      if (stub) setVersionHistoryTarget(stub);
    });

    const warnDataUnavailable = useStableCallback(() => {
      alert({
        alertType: "warning",
        title: t("fileSidebar.dataLostTitle", "File data is unavailable"),
        body: t(
          "fileSidebar.dataLostBody",
          "Couldn't find this file's contents. Add it again to keep working with it.",
        ),
        expandable: false,
        durationMs: 6000,
      });
    });

    // Kebab: download a copy (desktop saves via the native dialog). Routed
    // through the policy wrapper so export policies enforce here too.
    const handleDownload = useStableCallback(async (fileId: FileId) => {
      const stub = allFileStubs.find((s) => s.id === fileId);
      const file = await fileStorage.getStirlingFile(fileId);
      if (!file) {
        warnDataUnavailable();
        return;
      }
      try {
        await downloadFileWithPolicy({
          data: file,
          filename: stub?.name ?? file.name,
          fileId: fileId,
        });
      } catch (error) {
        console.error("[FileSidebar] Download failed:", error);
        alert({
          alertType: "error",
          title: t("fileSidebar.downloadFailed", "Download failed"),
          body: error instanceof Error ? error.message : String(error),
          expandable: false,
        });
      }
    });

    const oneDriveSave = useOneDriveSave();
    const oneDriveHandlers = useMemo(() => {
      const forStub =
        (act: (stub: StirlingFileStub) => unknown) => (fileId: FileId) => {
          const stub = allFileStubs.find((s) => s.id === fileId);
          if (stub) void act(stub);
        };
      return {
        save: forStub(oneDriveSave.save),
        saveCopy: forStub(oneDriveSave.saveCopy),
        saveToFolder: forStub(oneDriveSave.saveToFolder),
        open: forStub(oneDriveSave.openInOneDrive),
      };
    }, [allFileStubs, oneDriveSave]);

    const handleDuplicate = useStableCallback(async (fileId: FileId) => {
      const stub = allFileStubs.find((s) => s.id === fileId);
      if (!stub) return;
      try {
        const copyId = await duplicateStoredFile(
          stub,
          allFileStubs.map((s) => s.name),
          addFiles,
        );
        if (!copyId) {
          warnDataUnavailable();
          return;
        }
        await refreshStubs();
      } catch (error) {
        console.error("[FileSidebar] Duplicate failed:", error);
        alert({
          alertType: "error",
          title: t("fileSidebar.duplicateFailed", "Could not duplicate file"),
          body: error instanceof Error ? error.message : String(error),
          expandable: false,
        });
      }
    });

    const handleRename = useStableCallback((fileId: FileId) => {
      const stub = allFileStubs.find((s) => s.id === fileId);
      if (stub) setRenameTarget(stub);
    });

    const handleConfirmRename = useStableCallback(async (name: string) => {
      const stub = renameTarget;
      if (!stub) return;
      const saved = await renameStoredFile(
        stub,
        name,
        fileActions.updateStirlingFileStub,
      );
      if (!saved) {
        throw new Error(
          t("fileSidebar.rename.error", "Could not rename the file."),
        );
      }
      setRenameTarget(null);
      await refreshStubs();
    });

    // Desktop-only; a no-op stub on web, where this stays hidden.
    const { canOpenInNewWindow, openInNewWindow } = useOpenInNewWindow();
    const handleOpenInNewWindow = useStableCallback((fileId: FileId) => {
      const stub = allFileStubs.find((s) => s.id === fileId);
      if (stub) openInNewWindow(stub);
    });

    useEffect(() => {
      if (!pendingViewFileId) return;
      const isInWorkbench = state.files.ids.some(
        (id) => (id as string) === pendingViewFileId,
      );
      if (isInWorkbench) {
        setPendingViewFileId(null);
        setActiveFileId(pendingViewFileId);
        navActions.setWorkbench("viewer");
      }
    }, [pendingViewFileId, state.files.ids, setActiveFileId, navActions]);

    // SaaS groups by classification label; core returns null → one flat, recency-sorted list.
    const fileGroups = useFileSidebarGroups(allFileStubs);
    const workbenchIds = useMemo(
      () => new Set(state.files.ids.map((id) => id as string)),
      [state.files.ids],
    );
    // How many rendered stubs share each lineage — >1 means split siblings, which
    // must key by their unique leaf id rather than the shared lineage (see renderFileRow).
    const lineageCounts = useMemo(() => {
      const counts = new Map<string, number>();
      for (const s of allFileStubs) {
        const k = s.originalFileId ?? s.id;
        counts.set(k, (counts.get(k) ?? 0) + 1);
      }
      return counts;
    }, [allFileStubs]);
    // Foldered files are kept: the user filed them deliberately.
    const clearableStubs = useMemo(
      () => allFileStubs.filter((s) => s.folderId == null),
      [allFileStubs],
    );
    const openClearTargetIds = useMemo(() => {
      const open = new Set(state.files.ids.map(String));
      return new Set(
        (clearTargets ?? []).filter((s) => open.has(s.id)).map((s) => s.id),
      );
    }, [clearTargets, state.files.ids]);
    const handleConfirmClearRecents = useCallback(
      async (skipOpen: boolean) => {
        const removed = await fileActions.clearRecentFiles(
          (clearTargets ?? []).map((s) => s.id),
          skipOpen ? new Set(state.files.ids.map(String)) : undefined,
        );
        // A cleared file's unsaved changes went with it; left set, the flag would
        // prompt about them on the next navigation.
        if (activeFileId && removed.includes(activeFileId as FileId)) {
          navActions.setHasUnsavedChanges(false);
        }
        await refreshStubs();
      },
      [
        clearTargets,
        state.files.ids,
        fileActions,
        refreshStubs,
        activeFileId,
        navActions,
      ],
    );

    const [groupOpen, setGroupOpen] = useState<Record<string, boolean>>({});
    const setGroupOpenState = useCallback(
      (id: string, open: boolean) =>
        setGroupOpen((prev) => ({ ...prev, [id]: open })),
      [],
    );

    const reportUploadFailure = useCallback(
      (err: unknown) =>
        alert({
          alertType: "error",
          title: t("fileSidebar.uploadFailedTitle", "Upload failed"),
          body:
            err instanceof Error
              ? err.message
              : t(
                  "fileSidebar.uploadFailedBody",
                  "Could not add the selected files.",
                ),
          isPersistentPopup: false,
        }),
      [t],
    );

    const handleCloudPick = useCallback(
      async (picker: CloudFilePicker) => {
        const files = await picker.openPicker({ multiple: true });
        if (files.length === 0) return;
        try {
          await trackIngest(async () => {
            if (onPickCloudFiles) {
              await onPickCloudFiles(files);
              return;
            }
            await addFiles(files);
            if (!staysOnAdd) {
              navActions.setWorkbench("viewer");
            }
          });
        } catch (err) {
          console.error("[FileSidebar] Cloud file ingest failed", err);
          reportUploadFailure(err);
        }
      },
      [
        trackIngest,
        addFiles,
        navActions,
        staysOnAdd,
        onPickCloudFiles,
        reportUploadFailure,
      ],
    );

    const failedPicker = cloudPickers.find((picker) => picker.error);
    useEffect(() => {
      if (!failedPicker?.error) return;
      alert({
        alertType: "error",
        title: failedPicker.failedTitle,
        body: failedPicker.error,
        expandable: false,
        durationMs: 8000,
        ...(failedPicker.reconnectNeeded
          ? {
              buttonText: t("oneDriveSave.reconnect", "Reconnect"),
              buttonCallback: () => navigate(CONNECTED_ACCOUNTS_SETTINGS_PATH),
            }
          : {}),
      });
      failedPicker.clearError();
    }, [failedPicker, navigate, t]);

    // Which file is currently open in the viewer - stable ID, never index-derived.
    const viewedWorkbenchId =
      currentWorkbench === "viewer" ? activeFileId : null;

    const handleEyeClick = useStableCallback(
      async (fileId: FileId, _e?: React.MouseEvent) => {
        const stub = allFileStubs.find((s) => s.id === fileId);
        if (!stub) return;

        const isCurrentlyViewed = !!(
          viewedWorkbenchId && viewedWorkbenchId === (stub.id as string)
        );

        if (isCurrentlyViewed) {
          return;
        }

        // Switching to a different file while viewer is open - guard against unsaved changes.
        const performSwitch = async () => {
          const alreadyInWorkbench = state.files.ids.some(
            (id) => (id as string) === (stub.id as string),
          );

          if (!alreadyInWorkbench) {
            await fileActions.addStirlingFileStubs([stub], {
              selectFiles: true,
            });
          }

          // Route through pendingViewFileId so both setActiveFileIndex + setWorkbench fire together.
          setPendingViewFileId(stub.id);
        };

        if (currentWorkbench === "viewer" && viewedWorkbenchId) {
          requestNavigation(() => {
            void performSwitch();
          });
        } else {
          await performSwitch();
        }
      },
    );

    // A row is a recent file, not a toggle: a click opens it in the viewer.
    const handleFileClick = useStableCallback(async (fileId: FileId) => {
      const stub = allFileStubs.find((s) => s.id === fileId);
      if (!stub) return;
      // Its bytes are gone; opening it can only fail. Say so instead of a
      // click that goes nowhere.
      if (stub.dataUnavailable || lostFileIds.has(fileId)) {
        warnDataUnavailable();
        return;
      }
      if (viewedWorkbenchId === (stub.id as string)) return;
      await handleEyeClick(fileId);
    });

    // Adds library files to the workbench by stub, so each keeps its ID.
    const handleAddRecentFiles = useStableCallback(
      async (stubs: StirlingFileStub[]) => {
        if (stubs.length === 0) return;
        await fileActions.addStirlingFileStubs(stubs, { selectFiles: true });
      },
    );

    // The page editor already shows every open file as a track, so the sidebar drops
    // the recent list there and offers a picker for adding more.
    const showRecentList = compact || currentWorkbench !== "pageEditor";
    const [recentPickerOpen, setRecentPickerOpen] = useState(false);

    // Shared ingest path for both the native picker and drag-and-drop.
    // Per-tool validation happens downstream.
    const ingestFiles = useStableCallback(async (files: File[]) => {
      if (files.length === 0) return;
      await trackIngest(async () => {
        if (onUploadFiles) {
          await onUploadFiles(files);
          return;
        }
        await addFiles(files);
        // A tool that pinned its own workbench surface owns it - switching to
        // the viewer here strands the upload outside the tool being used.
        if (!staysOnAdd && !currentWorkbench.startsWith("custom:")) {
          navActions.setWorkbench("viewer");
        }
      });
    });

    const handleNativeFilePick = useStableCallback(
      async (e: React.ChangeEvent<HTMLInputElement>) => {
        const input = e.target;
        try {
          await ingestFiles(Array.from(input.files ?? []));
        } catch (err) {
          console.error("[FileSidebar] Native file pick failed", err);
          reportUploadFailure(err);
        } finally {
          input.value = "";
        }
      },
    );

    const openNativeFilePicker = useStableCallback(() => {
      void openFilesFromDisk({
        onFallbackOpen: () => nativeFileInputRef.current?.click(),
      })
        .then(ingestFiles)
        .catch((err) => {
          console.error("[FileSidebar] Native file pick failed", err);
          reportUploadFailure(err);
        });
    });

    // Drops here go through the workbench's target, whose overlay covers the
    // workbench rather than this sidebar.
    const dropHandlers = useWorkbenchFileDrop(true);

    const eligibleFileIds = useToolEligibleFileIds();

    const renderFileRow = (stub: StirlingFileStub) => {
      const isInWorkbench = workbenchIds.has(stub.id);
      const workbenchFileId = isInWorkbench ? stub.id : undefined;
      const isViewedInViewer = !!(
        viewedWorkbenchId && viewedWorkbenchId === (stub.id as string)
      );
      const isActive = isViewedInViewer;
      const isEncryptedFile = stub.processedFile?.isEncrypted === true;
      const thumbnailUrl =
        (workbenchFileId
          ? state.files.byId[workbenchFileId]?.thumbnailUrl
          : undefined) || stub.thumbnailUrl;
      const fileOrigin = getFileOrigin(stub);
      const dataUnavailable =
        stub.dataUnavailable === true || lostFileIds.has(stub.id);
      // Damage is detected while hydrating, so only workbench files carry it.
      const isDamaged = workbenchFileId
        ? state.files.byId[workbenchFileId]?.processedFile?.isDamaged === true
        : false;
      // Lineage keys preserve rows across version changes; split siblings need unique leaf IDs.
      const lineageKey = stub.originalFileId ?? stub.id;
      const rowKey =
        (lineageCounts.get(lineageKey) ?? 0) > 1
          ? (stub.id as string)
          : lineageKey;
      return (
        <FileItem
          isToolSkipped={
            isInWorkbench &&
            eligibleFileIds !== null &&
            !eligibleFileIds.has(stub.id)
          }
          key={rowKey}
          fileId={stub.id}
          name={stub.name}
          size={stub.size}
          lastModified={stub.lastModified}
          isActive={isActive}
          isViewedInViewer={isViewedInViewer}
          thumbnailUrl={thumbnailUrl}
          isEncrypted={isEncryptedFile}
          onClick={handleFileClick}
          onEyeClick={handleEyeClick}
          dataUnavailable={dataUnavailable}
          isDamaged={isDamaged}
          onRepair={damagedRepair?.repair}
          policies={policyFileBadges.get(stub.id) ?? NO_POLICIES}
          onDelete={handleSidebarDelete}
          onDownload={handleDownload}
          onRename={handleRename}
          onDuplicate={handleDuplicate}
          onOpenInNewWindow={
            canOpenInNewWindow(stub) ? handleOpenInNewWindow : undefined
          }
          onSaveToCloud={handleSaveToCloud}
          canSaveToCloud={storageEnabled && fileOrigin !== "shared-with-me"}
          isUploadedToCloud={fileOrigin === "cloud"}
          hasOneDriveOrigin={Boolean(stub.cloudOrigin)}
          oneDriveUnsaved={
            oneDriveSave.available && hasUnsavedCloudChanges(stub)
          }
          oneDriveName={stub.cloudOrigin?.name}
          onOpenInOneDrive={
            stub.cloudOrigin?.webUrl ? oneDriveHandlers.open : undefined
          }
          savingToOneDrive={oneDriveSave.saving === stub.id}
          onSaveToOneDrive={
            oneDriveSave.available ? oneDriveHandlers.save : undefined
          }
          onSaveCopyToOneDrive={
            oneDriveSave.available ? oneDriveHandlers.saveCopy : undefined
          }
          onSaveToOneDriveFolder={
            oneDriveSave.canSaveToFolder
              ? oneDriveHandlers.saveToFolder
              : undefined
          }
          onVersionHistory={handleVersionHistory}
          hasVersionHistory={(stub.versionNumber ?? 1) > 1}
          primaryLabel={
            classificationEnabled && stub.classificationLabels?.[0]
              ? labelName(stub.classificationLabels[0])
              : undefined
          }
        />
      );
    };

    const sidebarActions: NonNullable<FileSidebarProps["extraActions"]> = [
      ...(extraActions ?? []),
    ];

    return (
      <div
        ref={ref}
        className={
          compact ? "file-sidebar file-sidebar--compact" : "file-sidebar"
        }
        style={{
          width: SIDEBAR_WIDTH,
          minWidth: SIDEBAR_WIDTH,
          maxWidth: SIDEBAR_WIDTH,
        }}
        data-sidebar="file-sidebar"
        data-tour="quick-access-bar"
        {...(compact ? {} : dropHandlers)}
      >
        <div className="file-sidebar-inner">
          <SidebarHeader />

          <input
            ref={nativeFileInputRef}
            type="file"
            multiple
            // The global workspace accepts all formats for conversion, merging and extraction.
            style={{ display: "none" }}
            onChange={handleNativeFilePick}
            data-testid="file-input"
          />

          <NavSurface
            className="file-sidebar-controls"
            hidden={sidebarActions.length === 0}
          >
            {sidebarActions.map((action) => (
              <SidebarActionRow key={action.label} action={action} />
            ))}
          </NavSurface>

          <NavSurface className="file-sidebar-files-box">
            <div
              className="file-sidebar-scroll"
              aria-busy={ingestsInFlight > 0}
            >
              <FileLibrarySection
                loaded={stubsLoaded}
                stubs={
                  compact && maxFiles
                    ? allFileStubs.slice(0, maxFiles)
                    : allFileStubs
                }
                groups={compact ? null : fileGroups}
                groupOpen={groupOpen}
                onGroupOpenChange={setGroupOpenState}
                renderFileRow={renderFileRow}
                cloudPickers={cloudPickers}
                onCloudPick={(picker) => void handleCloudPick(picker)}
                onAddFiles={openNativeFilePicker}
                listHidden={!showRecentList}
                onAddFromRecent={() => setRecentPickerOpen(true)}
                onClearRecents={
                  clearableStubs.length > 0
                    ? () => setClearTargets(clearableStubs)
                    : undefined
                }
              />
            </div>
          </NavSurface>
        </div>

        <AddFromRecentModal
          opened={recentPickerOpen}
          onClose={() => setRecentPickerOpen(false)}
          stubs={allFileStubs}
          openIds={workbenchIds}
          unavailableIds={lostFileIds}
          onAdd={handleAddRecentFiles}
        />

        <BulkUploadToServerModal
          opened={Boolean(saveToServerTarget && saveToServerTarget.length > 0)}
          onClose={() => setSaveToServerTarget(null)}
          files={saveToServerTarget ?? []}
          onUploaded={refreshStubs}
        />

        <VersionHistoryModal
          opened={Boolean(versionHistoryTarget)}
          onClose={() => setVersionHistoryTarget(null)}
          file={versionHistoryTarget}
          onChanged={refreshStubs}
        />

        <RenameFileDialog
          opened={Boolean(renameTarget)}
          fileName={renameTarget?.name ?? ""}
          onClose={() => setRenameTarget(null)}
          onSubmit={handleConfirmRename}
        />

        <DeleteFilesDialog
          opened={Boolean(deleteTarget)}
          files={deleteTarget ? [deleteTarget] : []}
          onClose={() => setDeleteTarget(null)}
          onConfirm={handleConfirmSidebarDelete}
        />

        <ClearRecentsDialog
          opened={clearTargets !== null}
          clearCount={clearTargets?.length ?? 0}
          openCount={openClearTargetIds.size}
          onClose={() => setClearTargets(null)}
          onConfirm={handleConfirmClearRecents}
        />

        {/* Getting-started checklist, floating above the footer (SaaS only). */}
        <SidebarChecklistSlot />

        <NavFooter
          className="file-sidebar-footer-box"
          displayName={displayName}
          profilePictureUrl={profilePictureUrl}
          onOpenSettings={onOpenSettings}
          showAccount={!accountHoisted}
          credits={credits}
          onOpenPlan={openPlan ?? undefined}
        />

        <SidebarChat />
      </div>
    );
  },
);

export default FileSidebar;
