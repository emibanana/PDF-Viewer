# Handoff: cleanup run of 2026-12-04

Nothing from this run is committed. About 130 files are changed in the working tree; review before committing. The user deleted `docs/KNOWN-GAPS.md` on purpose; do not recreate it.

## State of the tree
`tsc`, oxlint and vitest (core+studio, 549 files, 5823 tests) are green. Nothing is committed.

## Done this run
- Pruned 153 extraneous `node_modules` packages.
- Single-page mode: fit-page is re-requested one frame after the document loads (`studio/components/viewer/SinglePageView.tsx`, now takes `documentId`; the core stub and `LocalEmbedPDF.tsx` updated). Not checked on screen.
- Removed the OG/SEO pipeline (scripts, `og_images`, data files, prerender plugin, taskfile and formatter entries).
- Removed dead login, onboarding, OneDrive/Google Drive, accounts and analytics code, 157 en-US locale keys, and the `@azure/msal-browser`, `posthog-js` and Google typings dependencies. Tours stay, run by `core/components/onboarding/TourHost.tsx`.
- Deleted 26 Playwright specs for removed features, plus `desktop-processor.spec.ts`. Stripped login, cookie-consent and JWT stubs from the remaining specs and `tests/helpers`; deleted `helpers/login.ts`, `live-api.ts`, `test-base.ts`.
- Leftovers: removed `posthog-js` entries from `3rdPartyLicenses.json`, dead CSS, `useBaseUrl`, and the `ogTitle`/`ogImage`/`ogUrl` fields of `useDocumentMeta`.
- `build-msi.ps1 -Scope user` built 0.2.21 (the script bumps the version). Sizes: MSI 19.9 MB (was 36.4 MB at 0.2.15), exe 27.7 MB (was 44.5 MB), `frontend/dist` 52.7 MB, of which about 29 MB is `.toml` locale files. Installed size of 0.2.21 was not measured; the installed 0.2.20 is 42.2 MB.

## Still to do
1. **axios and the `apiClient` stack** (the last piece of server plumbing). Removed so far: the server font list (device fonts now come from the Rust `installed_fonts` commands through the studio `localFontSource`, bundled script fonts from `public/fonts`), notifications, failure reporting, tool recommendations and the usage tracker, cloud-storage upload and delete, Show JavaScript, Edit Table of Contents, Add Attachments, auto-redact (Redact is manual only), damaged-file Repair, the text editor's server OCR, create-PDF from a file and the whole convert subsystem. "Create unprotected copy" and "Remove opening password" now run client-side through `decryptPdf` (core throws, studio overrides with pdf-lib). Still calling `/api/v1/...`: `formFill/formApi` and the PDFBox provider in `FormFillContext` (Create and Modify modes need it), `useToolOperation` / `useToolApiCalls` and the remaining server-backed tool operations (the studio overrides replace most), `pdfSessionUnlock`, `signatureStorageService`, `tableOfContentsService`, `FileSelectorPicker`'s sibling helpers `shareBundleUtils` / `serverStorageBundle`. Do it caller by caller with `tsc` after each, then drop `axios` from `package.json`, run `npm install --package-lock-only`, and remove its licence entry. Keep client-side tools (PDFium, pdf-lib). Core files cannot import studio-only modules (the `core` vitest project resolves without studio): use a core seam file that studio overrides.
2. **Run the Playwright specs** (177 left, ~48k lines). No download is needed: Chrome is installed, so run with the system Chrome (for example `channel: "chrome"` on the `stubbed` project, or `--project=stubbed` with that channel set in `playwright.config.ts`). Use `--workers=2`; the PC was very slow under parallel load. Fix or delete failing specs. Specs the cleanup agent flagged as possibly testing gone features: `super-search`, `workbench-session-restore`, the `settings-*` and admin-settings specs, the admin cases in the auto-form-detection specs, and the cert-sign "server deployment" case. `cert-sign-wizard`, `pdf-permission-lifecycle` and `signed-pdf-edit-policy` still stub `/config/app-config` inline; the fetch is gone, so remove those stubs.
3. **Snap gap**: `CENTRE_MAX_GAP = 12` in `studio/services/markups/snapGeometry.ts` is a guess; tune on real drawings.
4. **Single-page sliver**: zoomed past fit-page, a sliver of the neighbouring page can show. Not addressed.
5. **Minor leftovers**: `scripts/find-unused-css.mjs` flags all 185 classes as unused, so it is untrustworthy; unused classes remain in compare, `FilesPage.css`, `BulkSelectionPanel` and `IconRegistry` CSS, unverified. The `onedrive` icon entry in `core/icons/icons.ts` remains. `3rdPartyLicenses.json` still lists axios until it is removed. `api-stubs.ts` and `stub-test-base.ts` fail `prettier --check` (the repo uses oxfmt).
6. **Size**: the 42 shipped locales dominate `dist`. Trimming or lazy-loading languages is a product decision, not made.
7. Rebuild the MSI after the above and re-measure installed size. Then commit.

## Notes
- Subagent reports were not independently reviewed beyond the check results they quoted.
- Playwright's browsers are not installed and must not be downloaded. Test the UI in the built-in browser pane, or with the Playwright CLI against the installed Chrome.
