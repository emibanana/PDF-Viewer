# Known gaps (as of 0.2.21)

What is unverified or left behind after the markup fixes and the core cleanup.

## Not checked on screen
- Centre-line snap pairs edges up to 12 pt apart (`CENTRE_MAX_GAP` in `snapGeometry.ts`). The value is a guess; tune it on real drawings.

## Known behaviour limits
- Single-page mode fits one page natively but does not render one page only: zoomed past fit-page, a sliver of the neighbouring page can show.
- Single-page fit-page is now re-requested a frame after the document loads, so it should win over the default fit-width at startup. Not checked on screen.
- The toolbar icon change also shrinks the 1.5rem page-editor icons (select-all, delete) to 1.25rem.

## Left in the tree
- 177 Playwright `*.spec.ts` files (~48k lines) are not run by any task; the browsers are not installed here, so they have not been run. 26 specs for removed login, account, share and onboarding features were deleted; the rest (and `tests/helpers`) may still reference cookie consent and login stubs.
- `src/assets/3rdPartyLicenses.json` still lists posthog and msal until `scripts/generate-licenses.js` is rerun. Dead CSS remains (`.settings-page__nav-warning`, OneDrive badge classes). `useBaseUrl` and the `ogImage`/`ogTitle`/`ogUrl` fields of `useDocumentMeta` are unused.
- `dist` carries about 29 MB of `.toml` locale files, the largest single item in the web bundle.
- Cut: the onboarding modal flow (the Tours card in Settings and its tour host stay), first-run setup and login agreement, cookie consent, posthog and scarf analytics, the OneDrive and Google Drive pickers with their save targets, connected accounts, the account lookup and the 401-to-login redirect. `@azure/msal-browser`, `posthog-js` and the Google API typings are gone from `package.json`.
- Still there, all fed by a backend this app does not have: the `/api/v1/config/app-config` fetch and the `AppConfig` fields built on it (`enableLogin`, `isAdmin`, `storageEnabled` and similar, always false or absent), the `useAuth` stub and its callers (signing sessions, server folders, share links, the avatar footer and credits in `FileSidebar`), `useJwtConfigSync`, and the `apiClient` axios stack with its tool-operation callers. `axios` stays for that reason; removing it means removing the server-backed tool operations and config as one piece of work.
- Stories and Storybook are gone, so there is no component playground.
