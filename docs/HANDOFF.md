# Handoff, 14 December 2026

Read `AGENTS.md` first. This file is what is left after the Bluebeam markup work. Delete it once the open items are done.

## Before you start

- **The repository is public, and the main PC pushes its whole working tree to `main` automatically** (`sync <time>` commits). Never put client documents, probe files or anything private in the repo folder, even briefly.
- `main`'s history was rewritten on 14 December 2026. Clone fresh. Do not push from an older clone.
- `main` is the only branch.

## Where it stands

- Version 0.2.26. The Bluebeam markup work is on `main` but **not released**: the `v0.2.26` tag predates it, so a release needs a version bump.
- Checked on screen and in the desktop app on 14 December: cloud size, fill opacity, vertex dragging, bold after reload, the later pages of the second drawing set, save in place, and opening a link.

## Open items

1. Open a file saved by this app in Bluebeam Revu (edited cloud, text box, area, Cloud+). Never done.
2. While markup mode is on, clicking a link selects it; the button in its hover pop-up opens it. Owner has not said whether a click should open it.
3. New clouds use the engine's small scallops; Revu clouds keep their own size.
4. The browser build's download skips the save repairs (see "Markups and the PDF engine" in `docs/developer/FORK-FRONTEND-MAP.md`).

## Older open items

Carried from the 4 December handoff (full text: `git show dc6d479:docs/HANDOFF.md`). Check each before starting.

- Remove `axios` and the `apiClient` stack, caller by caller. It is still a dependency, and 26 source files still mention `/api/v1/`.
- Form Editor: later phases are open. Owner decisions: one Prepare mode; no PDF JavaScript runs; no auto-detect of fields; no Submit button, and an existing one does nothing; a signature field can be placed empty and does nothing when clicked.
- Rework the Playwright specs to fit the app (see Housekeeping in `docs/ROADMAP.md`). Run them with the installed system Chrome, `--workers=2`. Do not download Playwright's browsers.
- `CENTRE_MAX_GAP = 12` in `studio/services/markups/snapGeometry.ts` is a guess; tune it on real drawings.
- Zoomed past fit-page, a sliver of the neighbouring page can show.
- The shipped locales dominate the size of `dist`; trimming them is an owner decision.
- `docs/KNOWN-GAPS.md` was deleted on purpose; do not recreate it.

## Running it

From `frontend/`: `npm install`, then `npx tauri dev` for the desktop app, or `task frontend:dev` for the browser. On Windows, build tools are installed per user by the scripts in `scripts/windows/` (see `docs/developer/FORK-FRONTEND-MAP.md`).

```bash
npx tsc --noEmit -p tsconfig.studio.vite.json
npx oxlint --config oxlint.config.ts --max-warnings=0
npx vitest run --project core --project studio
```

The two drawing sets are client documents and are not in the repo. Copy them across yourself and keep them outside the repo folder.
