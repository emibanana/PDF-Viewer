# Workbench, open files and the file sidebar

All paths are under `frontend/src/editor/core/` unless noted.

## The model

- **Workbench** = the set of files currently open. State lives in `contexts/file/` (`FileReducer`, `fileActions`, hooks in `fileHooks.ts`; use `useFileState`, `useFileActions`, `useAllFiles`). Files not in the workbench still exist in the library (IndexedDB, `services/fileStorage`, read with `loadLeafMetadata()` as `StirlingFileStub`s).
- **Views** (`types/workbench.ts`): `viewer`, `pageEditor`, `signing`, and `custom:<id>`. The top bar has no view tabs: the viewer is the default, and the page editor opens from the Multi-Tool entry in the tool panel (the rail's Reader entry returns to the viewer). There is no Active Files grid; open files are listed in the sidebar and the viewer shows one at a time. Switch with `useNavigationActions().actions.setWorkbench`.
- **Which files a tool runs on** is `hooks/tools/shared/useToolFiles.ts`. In the viewer a tool starts with the file on screen and adds the open files ticked in its Files list; Merge (`ignoreViewerScope`) starts with every open file, less the unticked ones. Outside the viewer it is every open file. Ticks last until the tool closes or runs. `useViewScopedFiles.ts` is the file on screen only, for previews and for tools tied to one page view (Annotate, Redact, Reorganize Pages).
- **The Files list** (`components/tools/shared/FilesToolStep.tsx`) shows only when there is a choice: with one file open there is just an "Apply to more files…" link, which opens and ticks files without moving the viewer. A tool sets `files.picker` to `"all"` or `"none"` in `createToolFlow` to change this.
- Adding a library file to the workbench by stub (`fileActions.addStirlingFileStubs([stub], { selectFiles: true })`) keeps its id. `addFiles(File[])` makes a new id and a new library entry, so use it only for new bytes.
- `contexts/FilesModalContext.tsx` `openFilesModal` is only the OS file dialog now (the in-app library modal was removed). It is not a library picker.

## The sidebar (`components/shared/FileSidebar.tsx`, row: `FileSidebarFileItem.tsx`)

It is the "PDF Library": every stored file, newest first, with a per-row menu (view, rename, download, duplicate, cloud, version history, delete).

- **Viewer and custom views:** a plain recent list. Clicking a row opens the file in the viewer (`handleFileClick` -> `handleEyeClick`); the eye button on the viewed row closes the viewer. Rows carry no checkbox: the highlight only marks the file being viewed.
- **`pageEditor`:** the list is replaced by `AddFromRecentPrompt`, whose button opens `components/shared/AddFromRecentModal.tsx`, a multi-select dialog that adds many library files to the workbench at once (files already open or with lost data are shown disabled). The page editor shows one file (the viewer's active file). Files dropped on it, or picked with Insert pages from a file, become hidden source tracks that `PageTracks` merges into that file at the insertion caret.
- Row handlers are wrapped in `useStableCallback` so memoised rows do not re-render when the library reloads; `FileSidebar.test.tsx` asserts that, and mocks `FileSidebarFileItem` and `AddFromRecentModal`, so a new import from either module must be added to those mocks.

## Opening a file that is already open

`services/alreadyOpen.ts` `withoutAlreadyOpen(files, openStubs)` drops files that are already open (matched by disk path, else by name, size and date) and, when nothing new is left, asks with `studio/components/shared/AlreadyOpenDialog.tsx`: split view, new window, or just show it. Every entry point that opens files for viewing calls it (drop, the OS dialog, the sidebar, the landing page); a new one must too, and the page editor must not, since adding a file twice there inserts its pages. Across windows, and for files opened from Explorer or Finder, `src-tauri/src/commands/open_files.rs` holds which window has which path (`studio/hooks/useOpenFileRegistry.ts` reports it), focuses that window and sends it `file-already-open`. Saving gives a file a new id, so the split pane follows `parentFileId` (`useSplitChoices.ts`).

## Merge

`tools/Merge.tsx` needs two or more ticked files and merges them in the order the Sort Files step leaves them. Files are added through drag and drop, the sidebar's menu, or its Add from recent files.

## Save, not Download

There is no download in this app: the toolbar button is Save (Save icon, "Save" tooltip) and writes to the open file's path, or asks once for a location. In the page editor it saves every open file. `studio/hooks/useFileActionTerminology.ts` and `studio/hooks/useFileActionIcons.ts` give every shared "download" label and icon its Save wording, so a new button that reads `terminology.download` or `icons.download` already says and shows Save.

## One level of saving

A file is either saved or unsaved; there is no "applied but not saved" step the user has to know about. The workbench bar has two buttons, Save (Ctrl+S, from every view and tool) and Save as (a copy; the open file keeps its home). Save first makes the open editor commit its edits (annotations, page edits, form values) as a version, then writes each file to disk. Leaving a tool or view never prompts: `NavigationWarningModal` runs the editor's `onApplyAndContinue` silently and the file stays unsaved. The PDF text editor does the same through its viewer page tool's `onSave`. The page editor has no save buttons of its own, and Annotate has no Save Changes button. Closing the window asks once if any file is unsaved or an editor holds uncommitted edits.
