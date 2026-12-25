# Frontend map for this fork

Read this before touching `frontend/`. This fork is a local-only Windows desktop viewer with no backend. Product status lives in `docs/ROADMAP.md`.

## Layers

| Path (under `frontend/src/`) | What it is                                                                                                       |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `editor/core/`               | The editor UI: viewer, page editor, workbench, shared components. Began as Stirling-PDF code (MIT); now ours.   |
| `editor/studio/`             | Our layer on top of core: Tauri, Windows and viewer-specific code. A file here replaces the core file at its path. |
| `../src-tauri/`              | Rust host.                                                                                                       |

The upstream layers `editor/{desktop,proprietary,cloud,saas}/` and `processor/` carried a restrictive licence and nothing in core or studio reached them, so they were deleted. Never bring code from them back (for example from the Stirling-PDF repository): rewrite what you need. Core still has seams that only those layers used to fill; they are ordinary core code now and can be simplified when you touch them.

## How `@editor/*` resolves

In studio mode (`vite --mode studio`, `tsconfig.studio.vite.json`) `@editor/x` resolves to `studio/x` first, then `core/x`. A studio file at the same path as a core file replaces it for the whole app. `core/` is ours, so change behaviour in `core/` directly; do not add a shadow file just to avoid touching core. Where a studio file already shadows a core one (`studio/services/tableOfContentsService.ts`, `studio/components/viewer/readerPanel/`, `studio/components/viewer/markups/` and others), edit the studio file: it is what the app runs, and core's copy is a stub or fallback for core-only tests.

The two-tree layering is scheduled to go: see `docs/developer/MERGE-STUDIO-INTO-CORE.md` for the file-by-file merge plan. Do not add new shadow files in the meantime.

## Checks (run from `frontend/`)

| Check     | Command                                                                        | Notes                                                                                                                                                                               |
| --------- | ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Typecheck | `npx tsc --noEmit -p tsconfig.studio.vite.json` (or `task frontend:typecheck`) | The only typecheck that matters; it resolves `@editor/*` studio first, then core. |
| Lint      | `npx oxlint --config oxlint.config.ts --max-warnings=0`                        | Must be clean. Relative imports are banned except in `studio/**/*.test.*` (see below).                                                                                              |
| Tests     | `npx vitest run --project core --project studio`                               | `vitest run` with no `--project` also runs the `scripts` project.                                                                     |
| Format    | `npx oxfmt --write <files>`                                                    |                                                                                                                                                                                     |

Studio tests import their subject relatively (`./merge`). The studio vitest project takes aliases from a tsconfig that excludes test files, so `@editor/*` does not resolve inside them; `oxlint.config.ts` has an override for that.

## i18n

`public/locales/en-US/translation.toml` is the source. Two tests enforce it: `tests/missingTranslations.test.ts` (a key used in source must exist) and `tests/unusedTranslations.test.ts` (a key with no reference must be removed). Deleting a feature therefore means deleting its keys too; the test prints each as `Unused en-US translation: <dotted.key>`, and a table-with-a-value is stored as `_value`. Plural keys use `_one` / `_other`.

Settings has two sections, General and About. Super search finds a setting only through its row in `core/data/settingsSearchIndex.ts`, so add one with every new setting; `settingsSectionTargets.test.ts` fails when a `setting-*` id has none.

## Removed features (stale code and tests)

The "Wipe backend-only tools" commit removed the tool pages for compress, OCR, convert, repair, certSign, Automate and others. `types/toolId.ts` lists what is left; `OPERATION_ONLY_TOOL_IDS` are operations kept only because live features call them. Tests that still import a removed tool (for example `@editor/tools/Compress`) fail to resolve and should be rewritten or deleted along with the feature, not worked around.

Tests of removed tools were deleted or rewritten around live tools (rotate, sign, merge), and the brand-mark click tests in `pages/HomePage.startupView.test.tsx` went with the removed `.quick-nav-brand-button`. `core` and `studio` pass in full; new tests must not name a removed tool or route.

The Java backend, Gradle, Docker and `app/` are gone. Font fixtures for the text-editor tests live in `src/editor/core/tests/test-fixtures/fonts/`. There is no `engine/`, no Docker/Gradle workflow, two GitHub Actions workflows (`.github/workflows/build-mac.yml`, the macOS .dmg, and `build-linux.yml`, the .deb and AppImage) and no other release pipeline: checks run locally (`task check`), Windows releases are built by hand with `npx tauri build`, and `task pre-commit` runs its Python tools through pinned `uvx` calls.

## Left rail and reader panel

`core/components/shared/quickNav/QuickNavRailBase.tsx` measures its entries and folds the ones that do not fit into a "More" dropdown (`useOverflowedIds`, testid `quick-nav-more`); a new entry needs no extra work for that. The reader/editor left panel has one fixed width, `--reader-panel-w` in `studio/components/viewer/readerPanel/ReaderLeftPanel.css`; panels inside it must fit that width. Its scrollers show no scrollbar; a blurred bottom edge, driven by a CSS scroll timeline, says there is more below. Add a new scroller to both selector lists in that file. There is no documentation browser and no admin settings in this app: do not add them back.

There is one desktop layout at every window size: no phone layout and no viewport hooks. Both side panels retract to a strip with a chevron; below 64rem an open panel covers the workbench (`core/components/layout/sidePanels.css`).

## Units

Metric only: `POINT_TO_UNIT` in `core/utils/measurementUtils.ts` holds m, cm, mm and km, and `UNIT_OPTIONS`, the scale presets (`studio/services/markups/scalePresets.ts`) and `defaultExtent` follow it. Imperial units (ft, in, yd, mi), imperial presets and their locale keys were removed on purpose; do not add them back. A PDF whose `/VP` scale uses an imperial unit is read as having no scale (`parseScale` in `core/utils/pdfMeasurementExtraction.ts` drops units it does not know). The PDF point itself is defined as 1/72 inch, so that constant stays.

## User data (settings, signatures)

Everything the app remembers about the user lives in one file: `%APPDATA%\app.pdfviewer.desktop\user-data.json` (the Tauri `app_config_dir`, beside the window-state file). Rust commands `user_data_read` and `user_data_write` (`src-tauri/src/commands/user_data.rs`, atomic replace) own the file; `studio/services/userData.ts` loads it into localStorage before the app starts (`src/index.tsx` awaits it) and mirrors every later localStorage write back, debounced. Code keeps using localStorage, so a new setting is saved with no extra work.

- Not persisted: device and session keys (`NOT_PERSISTED_PREFIXES` in `userData.ts`: login tokens, workbench session, caches, notification read marks). A key that is neither is user data and goes to the file.
- Disk wins on load; the first run after an update has no file, so what localStorage holds becomes the file.
- Saved signatures: `studio/services/signatureStorageService.ts` shadows core's, which probed a backend URL the Tauri webview answers with `index.html` and so never saved. It writes localStorage, which lands in the file.
- Opened PDFs and the library are not here: they stay in the webview's IndexedDB (`%LOCALAPPDATA%\app.pdfviewer.desktop\EBWebView`).
- `index.html`'s first-paint script reads the theme and language from the webview's own localStorage, which holds last session's mirror.

## Open files that change on disk

`studio/hooks/useDiskChangeWatch.ts` (mounted from `useAppInitialization`, which sits **above** the viewer, so it must not call `useViewer`) polls the Rust command `file_disk_state` every 2 s and on window focus for every open file with a `localFilePath`. `studio/services/diskWatch.ts` holds one change detector per path (a change must hold for two polls, so a half-written file is not read) and is reset by `writeBlobToPath`, so the app's own save is never reported. A changed clean file is reloaded in place through core's `reconcileOpenFiles` seam, which `studio/contexts/file/storedFileReconciler.ts` shadows (it re-exports core's no-ops and overrides `reconcileOpenFiles`); one with unsaved edits asks first (`DiskChangeDialog`, hosted by `UnsavedPromptHost`). Limit: a change made between opening a file and the first poll is not seen, and a change while the app was closed shows last session's stored copy.

## Markups and the PDF engine

- EmbedPDF's engine (PDFium) redraws a markup's appearance on **every** update. It writes numbers in exponent form, which PDF does not allow, and drops other programs' captions; `studio/services/pdfEdit/engineAppearance.ts` repairs both. Its number rewrite must skip literal `(...)` and hex `<...>` strings: hex digits look like exponents.
- Save order (`studio/services/localFileSaveService.ts`): free text, fill opacity, engine repair, measure dictionaries. Only the desktop save runs these; the browser build's download is the engine's raw output.
- The engine writes bold and italic fonts into `/DA` as short names (`/HeBo`); `markupNormalize.ts` and `freeTextParts.ts` read them back.
- Revu sizes a cloud's scallops by the room `/Rect` leaves around the shape, not by `/BE /I`. `cloudSizeWrite` (`cloudModel.ts`) gives a loaded cloud the intensity that draws that size, and the save pass puts the file's `/I` back.
- An unedited markup shows the file's own appearance. `useAppearanceStream: false` on a tool or renderer throws it away for every markup it matches, including other programs'.
- Markups stack in the file's `/Annots` order. A `zIndex` on a renderer lifts every markup it matches above later ones, so Revu's filled callout boxes hid the photos and sketches drawn on them.

- A selected markup's properties are edited in one place, the Measure panel (`PropertiesPanel.tsx`); the floating bar's Properties button only opens it, and its list button opens and closes the Markups List. Line styles are the dash patterns in `core/components/annotation/shared/annotationStyle.ts`.
- A selected drawn shape is moved by its own line or area. The plugin moves it by its bounding box, which `selectionHandleUI.css` switches off; `useSelectedMarkupPointer.ts` hands presses on the shape to that box and puts the selected shape ahead of markups drawn above it. It finds the shape by the `cursor: move` style on the renderer's hit element, so a new renderer needs a transparent hit element with that cursor.
- Every colour field uses `core/ui/ColorPalette.tsx` (a matrix, with the free picker under "More colors"): as a dropdown through `PaletteColorInput` or `ColorInput`, never Mantine's `ColorInput` or `ColorPicker` directly.

## Right-click and Shift

- `core/utils/suppressWebviewMenu.ts` (installed in `bootstrap.tsx`) hides the webview's own right-click menu everywhere except text fields. A custom context menu needs only an `onContextMenu` handler. Dev tools still open with F12.
- Shift while moving a markup or dragging one of its points keeps it horizontal or vertical: `core/components/viewer/orthogonalAnnotationEdit.ts` wraps the annotation plugin's `updateDrag` and `transformAnnotation`, whose gestures ignore Shift. Check it after a plugin upgrade. Resize handles keep the plugin's Shift (aspect lock).

## Updates (download and install)

`studio/services/appUpdate.ts` asks `api.github.com/repos/emibanana/PDF-Viewer/releases/latest`; `UpdateDialog` (opened by the startup check or the Settings card) downloads and runs the installer through the Rust commands `download_update` and `install_update` (`src-tauri/src/commands/app_update.rs`). What a release must look like for that to work:

- Published, not a draft or pre-release (`/releases/latest` never returns those).
- Tag is a plain `vX.Y.Z` (`parseVersion` rejects suffixes such as `-rc1`) and is higher than the running version.
- Has an asset whose name ends `_x64_user.msi`, normally `PDF-Viewer_<version>_x64_user.msi` from `frontend/scripts/build-msi.ps1 -Scope user`. The all-users MSI is never auto-installed. A release without it makes the dialog open the release page instead.
- GitHub's automatic asset `digest` (`sha256:...`) is checked after the download; the size is checked too. Upload the asset as-is (re-zipping or re-uploading under another name breaks the match).
- Rust only downloads `https://github.com/emibanana/PDF-Viewer/releases/download/<tag>/<name>.msi`. If the repository is renamed or moved, change `RELEASE_URL_PREFIX` there and `LATEST_RELEASE_URL` in `appUpdate.ts` together.

To release: `build-msi.ps1` raises the patch version itself (`-NoBump` keeps it), so build first, then commit the four version files, push, and run `gh release create vX.Y.Z` with both MSIs; the tag starts the Mac and Linux builds, which attach the `.dmg`, the `.deb` and the AppImage. Run the browser tests against `dist/`, which that build leaves behind (`npx vite preview --mode studio`, `PLAYWRIGHT_BASE_URL`). To open the built app beside the installed one, build it with `-c` giving another `identifier`. The MSI cannot replace a running app cleanly, so ask the user to close it rather than ending the process.

The installer is fetched with Windows' own `curl.exe` (no extra HTTP crate), saved under `%TEMP%\PDF-Viewer-update`, then started with `msiexec /i`; the app closes every window through the normal close path, so the unsaved-changes prompt still applies. The "Do not remind me about updates" checkbox is the same flag as the Settings switch "Check for updates when the app starts" (`pdfviewer.updates.autoCheck` in localStorage); a manual "Check for Updates" still works when it is off.

## Scanned pages and OCR

`pdfTextEditor/util/ocrEngine.ts` is a core seam; the studio file calls the Rust `ocr_image` command (`Windows.Media.Ocr`, nothing bundled, none on macOS). `ocrImage.ts` cleans, turns and deskews the page picture, `ocrPage.ts` writes the words as invisible (Tr 3) text, and the scanned-text editing in `commands/scan*.ts` takes it from there. `commands/scanGrain.ts` matches paper and ink grain; its noise is seeded so undo and redo redraw the same pixels. Windows OCR reports no confidence, so attempts are ranked by `plausibility()`: upside-down pages read as plausible-looking junk, so test it with real recogniser output.

- Font fitting and page painting share the thread with scrolling and typing: background work waits on `util/userActivity.ts`, and per-pixel helpers (`boxBlur`, `medianInPlace`) must not allocate or sort per pixel window.
- The text layer is set in a loaded TrueType face, not a standard font name: PDFium writes one font object per text object for the latter.
- Search reads content order and a redraw appends to it, so `scanTextEdit.ts` moves the block's text, and the invisible text after it, back into reading order. Only text nothing paints over may move.
- PDFium's incremental save (signed files) writes again every object it loaded, page pictures included; `pdfdoc/passes/dropUnchangedObjects.ts` trims the new revision.
- `selectors.getStirlingFileStub` sees a new version only after the next render: pass the stub `createStirlingFilesAndStubs` returned instead.
- To drive the desktop dev app over CDP, add `.additional_browser_args("... --remote-debugging-port=9444")` in `commands/window.rs` (the WebView2 env var is ignored), and revert it after. Start it with `-c` giving another `identifier`: otherwise it shares the installed app's single-instance lock and the user's file opens land in it.

## Windows gotchas

- Files are CRLF on disk; git warns about it. Keep edits line-ending neutral (read and write with `newline=''` in scripts).
- Git Bash `/tmp` is not visible to a Windows `python`; pass paths through `cygpath -m`.
- `git stash` / `stash pop` rewrites the mtime of every dirty file. Avoid it on this working tree; compare with `git diff` or a worktree instead.

## Linux

- `src-tauri/tauri.linux.conf.json` is merged over `tauri.conf.json` on Linux only; the packages come from `.github/workflows/build-linux.yml`, which also drives the installed app with `scripts/linux/smoke-test.mjs`.
- Build on the oldest supported Ubuntu: a binary needs the glibc it was built with, or a newer one.
- WebKitGTK's GPU renderer loads `libGLESv2` at run time and aborts without it, so `lib.rs` turns that renderer off where the library is missing. Do not bundle it in the AppImage: Ubuntu 22.04's copy leaves the window blank on systems with newer OpenGL libraries, such as Ubuntu 24.04.
- WebKit sends a `pointerleave` when pointer capture ends, even if the pointer did not move, and the engine's line, square and circle handlers cancel on it (`clickToClickLineHandler.ts` withholds it between the two clicks).
- Printing and "edit in your image editor" open the default app for the type through GIO (`commands/external_edit.rs`). This app is skipped, or printing would open the pages in itself when it is the default PDF app.
- The webview is WebKitGTK, so what fails in WKWebView on macOS usually fails here too. No OCR, no in-app update install and no default-app button; a file dropped on the window has no disk path, so it is saved with Save as.

## Per-user tooling (no admin)

Build tools and dependencies a PC may lack are installed per user, never machine-wide, and wired in by script, so a fresh machine needs no manual steps:

- **Location:** `%USERPROFILE%\tools\<name>` (MSVC and the Windows SDK live in `tools\msvc`). Nothing is installed inside the repo, and no persistent PATH or registry changes are made.
- **Installer:** a script under `scripts/windows/` in the repo (`install-msvc.py`: downloads only from Microsoft's VS manifest, checks SHA-256, extracts without admin, writes `setup_x64.bat`). It is idempotent, so rerunning repairs a partial install.
- **Wiring:** `dev-env.ps1` at the repo root, dot-sourced, sets PATH/INCLUDE/LIB for the current PowerShell process only. It prefers a system Visual Studio Build Tools install and otherwise runs the installer on first use.
- **Entrypoints:** every build script dot-sources `dev-env.ps1` (`frontend/scripts/build-msi.ps1`, and `Build and Install.cmd` through it), so running the normal build is the whole setup. Do the same in any new build script.
- **Adding another tool:** same three parts (installer script in `scripts/windows/`, target `%USERPROFILE%\tools\<name>`, a block in `dev-env.ps1`).

The one prerequisite is Python on PATH, needed only for the first MSVC install.

## More

- Files, workbench and the library sidebar: `docs/developer/WORKBENCH-AND-FILE-SIDEBAR.md`
- Adding a tool: `docs/developer/ADDING_TOOLS.md`
- Comment rules: `docs/developer/CODE_COMMENTS.md`

## Startup

- Windows are built hidden (`commands/window.rs`) so the window-state plugin restores the saved position, size and maximised state before the first show. A visible build appears at the OS default spot and then jumps.
- `studio/hooks/usePdfEngineWarmUp.ts` shadows upstream's hook: the PDFium WASM compile and the viewer chunk start when the app mounts, not when a document is added.
- Measured in headless Edge on the production build (`vite build --mode studio`, served with `vite preview`): about 0.3 s of main-thread JS to the first screen, so the open of a file is dominated by the WASM and worker, not by app code. Profile with Playwright's CDP `Profiler` before optimising anything else.

## macOS

The only Mac build is the `build-mac.yml` workflow (Actions tab, or push a `vX.Y.Z` tag to attach the .dmg to that release): a universal `.dmg`, ad-hoc signed (`signingIdentity: "-"`), not notarized. On macOS 15 the first launch needs System Settings > Privacy & Security > Open Anyway; earlier versions allow right-click > Open. Nobody has run it on a Mac yet, so the items marked unverified below are from reading WebKit and Tauri source.

Where Mac differs from Windows on purpose:

- **Updates:** no in-app installer (that is the Windows MSI). The update card links to the release's `*_macos_universal.dmg`, or the release page while CI is still attaching it.
- **Print:** WKWebView cannot print the PDF engine's hidden iframe, so on a Mac Print opens a copy of the pages in Preview (`print_pdf_external`) and the user presses Cmd+P. `services/printExternal.ts` is the studio seam.
- **Quit:** macOS' stock Quit item terminates without a close request, so `lib.rs` installs its own menu whose Quit closes every window, which keeps the unsaved-changes prompt. Dock Quit and logout still skip it. The Edit items in that menu are what make copy and paste work in WKWebView.
- **Pinch zoom:** WebKit sends `gesture*` events, not Ctrl+wheel; `attachPinchGesture` in `useViewerWheelZoom.ts` feeds the same pinned-anchor zoom (unverified on a device).
- **Finder open:** arrives as `RunEvent::Opened`, not command-line arguments. Until the main window has collected its startup files it gets them, afterwards each file opens in a new window, like a second launch on Windows.
- **Fonts:** the Arial, Times New Roman, Courier New and Verdana substitutes are read from `/System/Library/Fonts/Supplemental`; Segoe UI and the CJK names stay on the bundled fonts. The `sysfont` URL comes from `convertFileSrc`, because Windows serves custom schemes as `http://<scheme>.localhost` and macOS as `<scheme>://localhost`.
- **External image edit:** `open` hands the PNG to the default app (Preview).
- **Save errors:** `commands/files.rs` maps Win32 error numbers on Windows and errno on Mac.

Not available on Mac: the "Default PDF app" card (hidden), Explorer thumbnails, and files dropped from Finder keep no disk path (WebView2 supplies paths on Windows through `dropped_paths.rs`; wry's drag handler cannot be enabled without breaking in-page drag and drop), so a dropped file saves with Save As.

`src-tauri/icons/icon.icns` is generated with `npx tauri icon icons/icon.png -o <scratch dir>`; copy only the `.icns`.
