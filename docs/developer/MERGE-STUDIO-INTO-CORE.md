# Merging `studio/` into `core/`

Status: **not started**. Tracked in `docs/ROADMAP.md` under Housekeeping.

## Why

`@editor/x` resolves to `editor/studio/x` first, then `editor/core/x` (`frontend/tsconfig.studio.vite.json`, `vite.config.ts`). That layering came from upstream, where other layers overrode core without editing it. We own both trees now, so the second copy of a file is a trap: the app runs the studio file, the `core` vitest project runs the core one, and an edit to the wrong copy changes nothing or breaks only the tests. A previous cleanup deleted core files that studio shadows and the `core` tests stopped resolving.

End state: one tree under `frontend/src/editor/`, one vitest project, no `@editor-studio/*` alias, no studio-first resolution, and no brand-asset overlay plugin.

## What counts as a shadow

A file at the same relative path in both `core/` and `studio/` (72 files at the time of writing). Regenerate the list before you start; it will have drifted:

```bash
cd frontend/src/editor/studio
find . -type f | sed 's|^\./||' | while read f; do [ -f "../core/$f" ] && echo "$f"; done
```

Studio files with no core twin are not shadows; they are just studio files and move as they are.

## Order of work

1. Merge the shadow pairs, one group below at a time. Run typecheck, lint and tests after each group.
2. `git mv` every remaining `studio/**` file to the same path under `core/`. Fix `@editor-studio/*` imports (only studio tests use it).
3. Collapse the configs: `tsconfig.studio.vite.json` and `tsconfig.json` paths, the `mode` switch in `vite.config.ts` (`VALID_MODES`, `effectiveMode`), the `core` and `studio` projects in `vitest.config.ts`, the `oxlint.config.ts` override for studio tests, and the `task` entries that name either mode.
4. Update `AGENTS.md`, `docs/developer/FORK-FRONTEND-MAP.md` (see the end of this file) and this file, then delete this file.

## The rule for each pair

Compare the two files, keep the behaviour the app runs today (the studio one, unless a group says otherwise), and put it at the core path. Do not keep a core "fallback": no core-only build exists any more. Core tests that exercised the stub should either test the real file or be deleted with it.

## Mapping

Paths are relative to `frontend/src/editor/`. Line counts are `core / studio`.

### A. Core is a stub or no-op; studio is the real implementation

Keep the studio content. Core's copy is a placeholder for the removed upstream layers.

| File | Lines | Note |
| --- | --- | --- |
| `components/shared/SaveErrorDialogHost.tsx` | 7 / 86 | |
| `components/shared/UnsavedPromptHost.tsx` | 4 / 52 | |
| `components/shared/UpdateStartupPopup.tsx` | 3 / 35 | |
| `components/shared/config/configSections/preferences/DefaultAppCard.tsx` | 4 / 50 | |
| `components/shared/config/configSections/preferences/SoftwareUpdatesCard.tsx` | 3 / 97 | |
| `components/viewer/SinglePageView.tsx` | 4 / 36 | |
| `components/viewer/ViewerSplitHost.tsx` | 11 / 55 | |
| `components/viewer/markups/MarkupsBottomDock.tsx` | 4 / 49 | |
| `components/viewer/markups/MeasureLabelLayer.tsx` | 7 / 208 | |
| `components/viewer/markups/useMarkupBarButtons.tsx` | 2 / 72 | |
| `components/viewer/markups/useMarkupTools.ts` | 11 / 179 | |
| `components/viewer/readerPanel/ReaderLeftPanel.tsx` | 6 / 230 | |
| `hooks/useAppInitialization.ts` | 10 / 99 | |
| `pages/MarkupsPopoutPage.tsx` | 4 / 82 | |
| `services/annotationAuthor.ts` | 4 / 19 | |
| `services/launchFiles.ts` | 8 / 32 | |
| `services/userData.ts` | 6 / 136 | Loaded before the app starts from `src/index.tsx` |
| `services/systemFonts.ts` | 8 / 44 | Tauri `invoke`; see the font plan in the roadmap |

### B. Core is the upstream server-calling version; studio is the client-side replacement

Core's copy talks to the deleted backend (`/api/v1/...`) or is the upstream implementation. Keep studio, delete core. Check that no core-only code or test imports something the core copy exports and the studio copy does not.

| File | Lines |
| --- | --- |
| `hooks/tools/addPassword/useAddPasswordOperation.ts` | 111 / 47 |
| `hooks/tools/addWatermark/useAddWatermarkOperation.ts` | 113 / 49 |
| `hooks/tools/changeMetadata/useChangeMetadataOperation.ts` | 179 / 35 |
| `hooks/tools/changePermissions/useChangePermissionsOperation.ts` | 103 / 44 |
| `hooks/tools/crop/useCropOperation.ts` | 84 / 29 |
| `hooks/tools/extractPages/useExtractPagesOperation.ts` | 85 / 28 |
| `hooks/tools/flatten/useFlattenOperation.ts` | 80 / 34 |
| `hooks/tools/getPdfInfo/useGetPdfInfoOperation.ts` | 205 / 187 |
| `hooks/tools/merge/useMergeOperation.ts` | 77 / 35 |
| `hooks/tools/removePages/useRemovePagesOperation.ts` | 64 / 33 |
| `hooks/tools/removePassword/useRemovePasswordOperation.ts` | 79 / 33 |
| `hooks/tools/reorganizePages/useReorganizePagesOperation.ts` | 72 / 25 |
| `hooks/tools/rotate/useRotateOperation.ts` | 66 / 29 |
| `hooks/tools/sanitize/useSanitizeOperation.ts` | 78 / 34 |
| `hooks/tools/split/useSplitOperation.ts` | 213 / 48 |
| `components/tools/addPageNumbers/useAddPageNumbersOperation.ts` | 99 / 48 |
| `components/viewer/CustomSearchLayer.tsx` | 126 / 81 |
| `constants/splitConstants.ts` | 80 / 14 |
| `services/signatureStorageService.ts` | 313 / 75 (core probed a backend URL; studio writes localStorage) |
| `hooks/usePdfEngineWarmUp.ts` | 66 / 15 |
| `tools/pdfTextEditor/util/externalImageEdit.ts` | 323 / 143 |

The operation hooks above are the `useToolOperation` pattern from `AGENTS.md`; studio versions call `studio/services/pdfEdit/*`. `core/constants/toolEndpoints.ts` and `core/types/toolApiTypes.ts` (which still name `/api/v1/...`) lose their last users here and can be pruned in the same change.

### C. Same size, real divergence: diff line by line

Neither is obviously a stub. Read both, keep the studio behaviour, and carry across anything core does that studio dropped.

| File | Lines |
| --- | --- |
| `components/viewer/ScaleCalibrationDialog.tsx` | 190 / 227 |
| `components/viewer/useCloseViewerDocument.ts` | 32 / 35 |
| `components/viewer/markups/useMarkupDockLayout.ts` | 11 / 11 |
| `components/viewer/useViewerSplitOpen.ts` | 9 / 9 |
| `components/viewer/studioAnnotationRenderers.ts` | 8 / 6 |
| `contexts/ToolRegistryProvider.tsx` | 48 / 43 |
| `contexts/file/storedFileReconciler.ts` | 87 / 77 (studio re-exports core's no-ops and overrides `reconcileOpenFiles`; flatten that) |
| `contexts/file/storedFileReconciler.test.ts` | 45 / 97 (both exist: keep one) |
| `hooks/useFileActionIcons.ts` | 13 / 12 |
| `hooks/useFileActionTerminology.ts` | 32 / 20 |
| `platform/openExternal.ts` | 12 / 11 |
| `services/downloadService.ts` | 52 / 62 |
| `services/fileDialogService.ts` | 31 / 39 |
| `services/localFileSaveService.ts` | 52 / 110 |
| `services/saveFeedback.ts` | 47 / 119 |
| `services/droppedFilePaths.ts` | 16 / 64 |
| `services/decryptPdf.ts` | 13 / 7 (core throws, studio uses pdf-lib) |
| `services/tableOfContentsService.ts` | 25 / 9 |
| `services/viewerBytes.ts` | 10 / 17 |
| `services/viewerDiscard.ts` | 8 / 13 |
| `services/viewerExportFinish.ts` | 11 / 30 |

### D. Brand assets: not an alias shadow

`assets/brand/**` and `icons/svg/stirling/stirling-mark.svg` (11 files) are overlaid by a copy plugin in `vite.config.ts` (the `effectiveMode === "studio"` block near line 452), not by alias resolution. Replace core's files with studio's, delete `studio/assets`, and remove the plugin block. The `Stirling*` file names are leftover upstream names; rename them if the references are few.

## Hazards

- `core/` tests run with no studio alias. After the merge there is one project; make sure no test still depends on a stub's behaviour (for example `decryptPdf` throwing).
- Do not delete a core file in group A or B before the studio file sits at the final path, or the typecheck passes (studio-first) while the `core` tests break.
- `git mv` and edit in separate commits so history follows the files.
- Keep line endings as they are on disk (CRLF).

## When this is done

Update `docs/developer/FORK-FRONTEND-MAP.md`: delete the "Layers" rows for `studio/` and the whole "How `@editor/*` resolves" section, drop the two-mode wording in "Checks", and change "studio" mentions in the other sections to the new paths. The rest of that file (checks, i18n, removed features, units, user data, updates, Windows gotchas, tooling, startup) is still needed; do **not** delete the file. Then delete this document.
