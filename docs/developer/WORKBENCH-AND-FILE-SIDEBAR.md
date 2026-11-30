# Workbench, open files and the file sidebar

All paths are under `frontend/src/editor/core/` unless noted.

## The model

- **Workbench** = the set of files currently open. State lives in `contexts/file/` (`FileReducer`, `fileActions`, hooks in `fileHooks.ts`; use `useFileState`, `useFileActions`, `useAllFiles`). Files not in the workbench still exist in the library (IndexedDB, `services/fileStorage`, read with `loadLeafMetadata()` as `StirlingFileStub`s).
- **Views** (`types/workbench.ts`): `viewer`, `pageEditor`, `signing`, and `custom:<id>`. The top bar has no view tabs: the viewer is the default, and the page editor opens from the Multi-Tool entry in the tool panel (the rail's Reader entry returns to the viewer). There is no Active Files grid; open files are listed in the sidebar and the viewer shows one at a time. Switch with `useNavigationActions().actions.setWorkbench`.
- **Tools act on every open file.** `hooks/tools/shared/useViewScopedFiles.ts` returns all workbench files, or only the viewed file in `viewer` mode (unless the tool passes `ignoreViewerScope`, as Merge does). There is no per-file "selected" scope: `useBaseTool` comments mention a selection, but the code returns all files. So a tick next to a file means nothing to tools; to include or exclude a file, open or close it.
- Adding a library file to the workbench by stub (`fileActions.addStirlingFileStubs([stub], { selectFiles: true })`) keeps its id. `addFiles(File[])` makes a new id and a new library entry, so use it only for new bytes.
- `contexts/FilesModalContext.tsx` `openFilesModal` is only the OS file dialog now (the in-app library modal was removed). It is not a library picker.

## The sidebar (`components/shared/FileSidebar.tsx`, row: `FileSidebarFileItem.tsx`)

It is the "PDF Library": every stored file, newest first, with a per-row menu (view, rename, download, duplicate, cloud, version history, delete).

- **Viewer and custom views:** a plain recent list. Clicking a row opens the file in the viewer (`handleFileClick` -> `handleEyeClick`); the eye button on the viewed row closes the viewer. Rows carry no checkbox: the highlight only marks the file being viewed.
- **`pageEditor`:** the list is replaced by `AddFromRecentPrompt`, whose button opens `components/shared/AddFromRecentModal.tsx`, a multi-select dialog that adds many library files to the workbench at once (files already open or with lost data are shown disabled). The page editor's tracks are the list of open files there.
- Row handlers are wrapped in `useStableCallback` so memoised rows do not re-render when the library reloads; `FileSidebar.test.tsx` asserts that, and mocks `FileSidebarFileItem` and `AddFromRecentModal`, so a new import from either module must be added to those mocks.

## Merge

`tools/Merge.tsx` needs two or more open files and merges every open file, in the order the Sort Files step leaves them. Files are added through drag and drop, Open from computer, or the sidebar's Add from recent files.

## Save, not Download

There is no download in this app: the toolbar button is Save (Save icon, "Save" tooltip) and writes to the open file's path, or asks once for a location. In the page editor it saves every open file. `studio/hooks/useFileActionTerminology.ts` and `studio/hooks/useFileActionIcons.ts` give every shared "download" label and icon its Save wording, so a new button that reads `terminology.download` or `icons.download` already says and shows Save.
