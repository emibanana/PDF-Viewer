# Handoff: cleanup run of 2026-12-04

Nothing from this run is committed. About 130 files are changed in the working tree; review before committing. The user deleted `docs/KNOWN-GAPS.md` on purpose; do not recreate it.

## First thing to do: get the tree green
The last full green run (typecheck, oxlint, vitest core+studio: 591 files, 6166 tests) was before the server-plumbing removal started. That work was killed half-way. At last check `npx tsc --noEmit -p tsconfig.studio.vite.json` failed with 4 errors:
- `core/contexts/AppConfigContext.tsx` and `core/hooks/useEndpointConfig.ts` import `@editor/hooks/useJwtConfigSync`, which was deleted.
- `core/hooks/useUrlSync.ts` (lines ~92, ~102) uses an undefined `checkPremiumAndSelect`.

Either finish removing those references or restore the deleted file from git (`git checkout HEAD -- <path>`; some deletions are staged). Then run the three checks from `frontend/`: `npx tsc --noEmit -p tsconfig.studio.vite.json`, `npx oxlint --config oxlint.config.ts --max-warnings=0`, `npx vitest run --project core --project studio`.

## Done this run
- Pruned 153 extraneous `node_modules` packages.
- Single-page mode: fit-page is re-requested one frame after the document loads (`studio/components/viewer/SinglePageView.tsx`, now takes `documentId`; the core stub and `LocalEmbedPDF.tsx` updated). Not checked on screen.
- Removed the OG/SEO pipeline (scripts, `og_images`, data files, prerender plugin, taskfile and formatter entries).
- Removed dead login, onboarding, OneDrive/Google Drive, accounts and analytics code, 157 en-US locale keys, and the `@azure/msal-browser`, `posthog-js` and Google typings dependencies. Tours stay, run by `core/components/onboarding/TourHost.tsx`.
- Deleted 26 Playwright specs for removed features, plus `desktop-processor.spec.ts`. Stripped login, cookie-consent and JWT stubs from the remaining specs and `tests/helpers`; deleted `helpers/login.ts`, `live-api.ts`, `test-base.ts`.
- Leftovers: removed `posthog-js` entries from `3rdPartyLicenses.json`, dead CSS, `useBaseUrl`, and the `ogTitle`/`ogImage`/`ogUrl` fields of `useDocumentMeta`.
- `build-msi.ps1 -Scope user` built 0.2.21 (the script bumps the version). Sizes: MSI 19.9 MB (was 36.4 MB at 0.2.15), exe 27.7 MB (was 44.5 MB), `frontend/dist` 52.7 MB, of which about 29 MB is `.toml` locale files. Installed size of 0.2.21 was not measured; the installed 0.2.20 is 42.2 MB.

## Still to do
1. **Server plumbing and axios** (the half-finished piece). Remove the `/api/v1/config/app-config` fetch and the `AppConfig` fields it feeds, the `useAuth` stub and its callers (signing sessions, server folders, share links, `FileSidebar` avatar and credits), `useJwtConfigSync`, and the `apiClient`/axios stack (about 90 files use it, including tool operations). Then drop `axios` from `package.json` and run `npm install --package-lock-only`. Do it in small steps with `tsc` after each; keep client-side tools (PDFium, pdf-lib).
2. **Run the Playwright specs** (177 left, ~48k lines). No download is needed: Chrome is installed, so run with the system Chrome (for example `channel: "chrome"` on the `stubbed` project, or `--project=stubbed` with that channel set in `playwright.config.ts`). Use `--workers=2`; the PC was very slow under parallel load. Fix or delete failing specs. Specs the cleanup agent flagged as possibly testing gone features: `super-search`, `workbench-session-restore`, the `settings-*` and admin-settings specs, the admin cases in the auto-form-detection specs, and the cert-sign "server deployment" case. `cert-sign-wizard`, `pdf-permission-lifecycle` and `signed-pdf-edit-policy` still stub `/config/app-config` inline; remove that once the fetch is gone.
3. **Snap gap**: `CENTRE_MAX_GAP = 12` in `studio/services/markups/snapGeometry.ts` is a guess; tune on real drawings.
4. **Single-page sliver**: zoomed past fit-page, a sliver of the neighbouring page can show. Not addressed.
5. **Minor leftovers**: `scripts/find-unused-css.mjs` flags all 185 classes as unused, so it is untrustworthy; unused classes remain in compare, `FilesPage.css`, `BulkSelectionPanel` and `IconRegistry` CSS, unverified. The `onedrive` icon entry in `core/icons/icons.ts` remains. `3rdPartyLicenses.json` still lists axios until it is removed. `api-stubs.ts` and `stub-test-base.ts` fail `prettier --check` (the repo uses oxfmt).
6. **Size**: the 42 shipped locales dominate `dist`. Trimming or lazy-loading languages is a product decision, not made.
7. Rebuild the MSI after the above and re-measure installed size. Then commit.

## Notes
- Subagent reports were not independently reviewed beyond the check results they quoted.
- Playwright's browsers are not installed; a Chromium download was started and killed. Do not restart it.
