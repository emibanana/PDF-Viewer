# Form Editor: client-side rebuild, progress

Status as of 2026-12-06. The Stirling-PDF Form Editor depended on a Java (PDFBox) server. It is being rebuilt to run fully in the app with no network. Nothing here is committed yet.

## Architecture (from the Opus advisor plan)

- **pdf-lib (`@cantoo/pdf-lib`) is the only writer.** Field dictionaries are built by hand and each field gets a generated `/AP` appearance stream. New code lives in `frontend/src/editor/core/services/pdfForms/`.
- **PDFium is the reader and renderer.** `PdfiumFormProvider` reads fields; Fill saves through PDFium `fillForm`.
- Planned for later phases: incremental save, ZapfDingbats check glyphs, `/MK /R` rotation matrices, CropBox-based rect conversion, `@pdf-lib/fontkit` for non-Latin field text.

## Owner decisions

| Topic | Decision |
| --- | --- |
| `@pdf-lib/fontkit` dependency | Approved |
| Create and Modify | Merged into one **Prepare** mode |
| Signature fields | Prepare can place an empty one; clicking it does nothing. Real digital signing is a separate feature |
| PDF JavaScript | Never run. Calculated fields and format scripts do not work |
| Form-data export (CSV/JSON/XLSX) | Dropped |
| Auto-detect fields | Not wanted |
| Submit button | Not offered in Prepare. A SubmitForm button in an existing PDF does nothing and makes no network call. Reset buttons keep working. Recorded in `docs/ROADMAP.md` as future work |

## Done

### Phase 0: security and correctness
- Removed `executePdfJs` from `FormFieldOverlay.tsx`. Only declarative button actions run: Named (Print, page navigation), ResetForm, URI after a confirm.
- `PdfiumFormProvider` fixes: multi-select from Ff bit 22, CropBox height for Modify Y, `/MaxLen`, combo Edit, Comb, Password, radio export values, multi-select values as `string[]`.

### Phase 1: Fill works with no server
- Deleted the PDFBox provider, `formApi.ts`, `fieldBundle.ts`, `formFieldMerge.ts` and the provider-switching logic.
- Fill and flatten run through PDFium; flatten drops `/AcroForm`.
- The CSV/JSON/XLSX export built here was then removed by decision (see above).

### Phase 2: Prepare mode
- One Prepare mode with a field-type palette and an empty Signature field; no Submit button.
- Fields are written through the pdf-lib writer in `core/services/pdfForms/`.

### Phase 3 (started): non-Latin field text
- `@pdf-lib/fontkit` added. `applyFieldEdits` embeds the bundled Noto Sans (whole, not subset) only when a value, option, label or tooltip in the batch needs more than Helvetica; characters it still lacks (CJK) are skipped per edit. 3 new tests.

- `/MK /R` set to the page rotation on every widget type, so fields stay upright on rotated pages (2 tests).
- Fill overlay: list boxes render as a scrolling list (were dropdowns); auto font size of choice fields is capped.

- Field appearance properties: text colour, background, border colour and width, text alignment (`NewFieldDefinition`/`ModifyFieldDefinition`, property editor, writer). `fontSize` is now stored in `/DA`, so it survives later appearance updates.
- Real-form check (a 9-page, 66-field credit application kept outside the repo): Fill found 65 fields, Prepare listed them, and a tooltip edit saved with every field and value intact. Fields with no name in the source PDF show as "undefined" (the file's own names).
- Not byte-confirmed in the running app: colours and alignment written by the new controls (unit-tested only; the Prepare and Fill overlays are HTML and do not draw PDF styling).

### Phase 6 (started): editing polish
- Redo (Ctrl+Y or Ctrl+Shift+Z) next to undo; a new edit ends the redo branch. Arrow keys nudge the selected field 1 pt (10 pt with Shift), pending or existing. Verified in the app.
- Pages that receive new fields get `/Tabs /R` (row order) unless the file already set one. A Row / Column / Structure control appears in Prepare once a new field exists (`FieldEditBatch.tabOrder`). Control shown in the app; the saved value is unit-tested only.
- Align and distribute: tick fields in the Prepare list (pending or existing, same page), then the Arrange bar offers align left/centre/right/top/middle/bottom, space across/down and same width/height. One undo reverts the whole operation. Verified in the app (align left on 3 fields, one Ctrl+Z restores).
- Existing fields' background, border, border width, text colour and alignment are read from the file (`pdfForms/fieldStyles.ts`) and shown in the property editor. Verified in the app; skipped above 30 MB.
- Already existed: copy/paste duplicate, delete, undo, move, resize, snap guides.

## Owner decision: no incremental save
Saves rewrite the whole file, so existing digital signatures become invalid. Accepted by the owner; do not build incremental save.

## Retest PDFs

`frontend/src/editor/core/tests/test-fixtures/form-editor/`: `blank.pdf` (draw fields on it in Prepare), `all-field-types.pdf` (one of each type, Cyrillic text default) and `all-field-types-rotated90.pdf` (same on a rotated page). Open them in the app after each change to Prepare or Fill. `formFixtures.test.ts` checks they still hold the fields; regenerate with `GENERATE_FORM_FIXTURES=1 npx vitest run formFixtures` from `frontend/`.

## Checks re-run 2026-12-06

- In-app (dev server, browser pane): drew text, checkbox, dropdown, list box, radio, button and signature in Prepare, saved, and all 7 read back in Fill with no `/api` requests; a Cyrillic text default saved and showed correctly. Not exercised: modify/delete after save, Reset button click, rotated page in the app.

- `tsc`, `oxlint` clean; full `vitest run --project core --project studio`: 522 files, 5361 passed, 1 skipped (after the phase 3 changes).

## Reported checks (from the build session, not independently re-run)

- `tsc` and `oxlint` clean after phase 2.
- 62 formFill and pdfForms tests pass, including 3 re-added `commitDesign` context tests.
- An earlier full vitest run had one stray-brace failure, since fixed. A clean full run after that fix was not reported.
- In the running app, Text and Signature fields were saved and reopened; the report was cut off, so coverage of the other field types is unconfirmed.

## Not done

- Edge cases left alone by choice: ZapfDingbats check glyphs, comparison in real viewers (Acrobat, Chrome), Adobe property parity such as format. The Reset button caption looks clipped in the HTML overlay (not investigated).
- Last full check: tsc, oxlint clean; vitest 523 files, 5370 passed, 1 skipped.
- An in-app check of every field type in Prepare mode (checkbox, radio, dropdown, list box, button; modify, delete, reopen).
- Commit: none made.

## What to do next

1. **Close out phase 2.** Run the full vitest suite once more (`npx vitest run --project core --project studio`) with `tsc` and `oxlint`, then open Prepare mode in the app and place, save and reopen every field type (text, checkbox, radio group, dropdown, list box, button, signature). Fix anything that fails before moving on.
2. **Phase 3: appearances.** Generate `/AP` streams for every field type so other viewers (Acrobat, browsers) show the fields the same way: checkbox and radio check glyphs, combo and list text, multi-line text, borders and fills, `/MK /R` rotation on rotated pages.
3. **Phase 4: page geometry and saving.** CropBox-based rect conversion, then incremental save so large files and existing signatures are not rewritten.
4. **Phase 5: non-Latin text.** Add `@pdf-lib/fontkit` and embed fonts for field text and appearances; the font library work already in the app can supply the faces.
5. **Phase 6: polish.** Move, resize, duplicate and align fields, tab order, field properties panel parity with Adobe's Prepare Form (name, tooltip, required, read-only, default value, format), undo and redo.
6. **Housekeeping.** Remove any dead form code left over from the server path, keep `docs/ROADMAP.md` marks in step (the "Create and edit form fields" row is still P5), and commit once the checks pass.

The exact scope of phases 4-6 comes from the advisor plan held in the build session's transcript, so confirm it there before starting.

## Known side effect elsewhere

Three files unrelated to forms were reformatted (formatting only) by an `oxfmt` run during the font work: `core/tools/pdfTextEditor/PdfTextEditor.tsx`, `core/tools/pdfTextEditor/components/EditorSidebar.tsx`, `studio/tools/pdfTextEditor/util/externalImageEdit.ts`. Left as is by the owner's choice.
