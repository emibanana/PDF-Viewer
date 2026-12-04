# Known gaps (as of 0.2.20)

What is unverified or left behind after the markup fixes and the core cleanup.

## Not checked on screen
- The five fixes (count subtotals, toolbar icon size, centre-line snap, Delete key, single-page mode) pass unit tests but were never run in the app.
- Centre-line snap pairs edges up to 12 pt apart (`CENTRE_MAX_GAP` in `snapGeometry.ts`). The value is a guess; tune it on real drawings.
- The Tauri build and MSI after the cleanup were built but not installed or smoke-tested.

## Known behaviour limits
- Single-page mode fits one page natively but does not render one page only: zoomed past fit-page, a sliver of the neighbouring page can show.
- If single-page is persisted on at startup, the default fit-width zoom may win the race against the one-off `FitPage` request.
- The toolbar icon change also shrinks the 1.5rem page-editor icons (select-all, delete) to 1.25rem.

## Left in the tree
- 203 Playwright `*.spec.ts` files (~52k lines) are not run by any task and have not been reviewed; many cover removed features.
- Dead branches remain inside still-imported core files (login, onboarding, OneDrive picker, accounts, analytics). Dependencies they use (msal, posthog-js, axios) stay until those are cut.
- `og-metadata.json` and `urlSeoOverrides.json` are stale (removed tools); the OG check reports them.
- Stories and Storybook are gone, so there is no component playground.
- `node_modules` holds extraneous packages; `npm prune` has not been run.
