# Handoff, 14 December 2026

Read `AGENTS.md` first. This file is the state of the Bluebeam markup work and what is left. Delete it once the open items are done.

## Before you start

- **The repository is public, and the main PC pushes its whole working tree to `main` automatically** (`sync <time>` commits). Never put client documents, probe files or anything private in the repo folder, even briefly.
- `main`'s history was rewritten on 14 December 2026. Clone fresh. Do not push from an older clone.
- `main` is the only branch.

## Where it stands

- Version 0.2.26. The work below is on `main` but **not released**: the `v0.2.26` tag predates it, so a release needs a version bump.
- On 14 December: type check and oxlint clean, comment lint clean on the recent work, 531 test files passed (5401 tests, 1 skipped).

## What the recent work did

The request: every markup in two real drawing sets should display as it does in Chrome, and be created and edited like the other tools.

- Callout (arrow leader and text box) tool.
- Translucent area markups display correctly.
- Text boxes: clicking outside ends editing, resize handles show, bold and italic come from the file, alignment changes apply, and missing-glyph squares are fixed.
- Saving: measurement captions written by Revu survive an edit, arrowheads no longer vanish, bold stays bold.
- A link in a PDF opens in the default browser in the desktop app.

Saving after touching every markup, then rendering with MuDF against the original, was done on both drawing sets: text, values, arrowheads and bold held.

## Things that cost time to find

- The engine (EmbedPDF 2.15.1, PDFium) redraws a markup's appearance on **every** update. It writes numbers in exponent form (`-8.7e-08`), which PDF does not allow, drops other programs' captions, and draws cloud scallops smaller than Revu does.
- `studio/services/pdfEdit/engineAppearance.ts` repairs the first two on save. Its number rewrite must skip literal `(...)` and hex `<...>` strings: hex digits look like exponents, and rewriting them garbles text.
- Save order in `studio/services/localFileSaveService.ts`: free text, fill opacity, engine repair, measure dictionaries.
- The engine writes bold and italic fonts into `/DA` as short names (`/HeBo`). `markupNormalize.ts` and `freeTextParts.ts` read them back.
- `.oxfmtrc.json` says 80 columns but studio files are formatted at about 127. Do not run `oxfmt` over studio files with the default config.
- In the browser build, Save also triggers a download.

## Not checked

- The desktop app (`npx tauri dev`): nothing in this round was tried there, including opening a link.
- Saved files have not been opened in Bluebeam.
- On screen: the fill-opacity slider, dragging individual vertices, bold text boxes after reload, and the later pages of the second drawing set.

## Open items

1. Run through the "Not checked" list above.
2. Cloud markups get smaller scallops than Revu's once edited. Not fixed.
3. While markup mode is on, clicking a link selects it; the button in its hover pop-up opens it. Make the click open it if that is not wanted.
4. Docs: add the engine notes above to `docs/developer/FORK-FRONTEND-MAP.md`, and check the callout and text box rows in `docs/ROADMAP.md` and the README table.

## Older open items

Carried from the 4 December handoff (full text: `git show dc6d479:docs/HANDOFF.md`). Check each before starting.

- Remove `axios` and the `apiClient` stack, caller by caller. It is still a dependency, and 26 source files still mention `/api/v1/`.
- Form Editor: later phases are open. Owner decisions: one Prepare mode; no PDF JavaScript runs; no auto-detect of fields; no Submit button, and an existing one does nothing; a signature field can be placed empty and does nothing when clicked.
- Run the Playwright specs (172) with the installed system Chrome, `--workers=2`. Do not download Playwright's browsers.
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
