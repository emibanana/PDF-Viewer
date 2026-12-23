# Roadmap: a free Bluebeam + Acrobat for Windows

PDF Viewer aims to be one free, open-source Windows app that covers the two paid tools most professionals juggle:

- **Bluebeam Revu** for markup, measurement and drawing review (architecture, engineering, construction).
- **Adobe Acrobat Pro** for editing, organising, converting and securing PDFs.

This document maps their best-known features onto our app, says what we already have, and groups the rest into phases. The marks in the tables below are the day-to-day status of each item.

| Mark | Meaning                                               |
| ---- | ----------------------------------------------------- |
| ✅   | In the app today                                      |
| 🟡   | Partly there (the note says what is missing)          |
| P1…P6 | Planned, in that phase (see [Phases](#phases))       |
| ➖   | Not planned (the note says why)                       |

Competitor features are taken from the public feature lists of Bluebeam Revu 21 (Complete) and Adobe Acrobat Pro as of late 2026. We are not affiliated with either company; their names are used only to describe compatibility and coverage.

---

## What "snappy" means here

Revu feels fast because it never makes you wait or hunt: one key picks a tool, the tool stays armed, properties change live, and a 200-sheet drawing set scrolls like a web page. Those are product requirements for us, not polish for later.

| Principle | Target |
| --- | --- |
| Open to first sharp page | Under 0.5 s for a typical PDF on the production build |
| Zoom and pan | No blank flashes, 60 fps on large-format vector sheets |
| Tool switching | Single-key shortcuts; switching never opens a dialog |
| Repeat work | Tools stay armed (tool lock); last-used style is remembered per tool |
| Editing a markup | Properties panel edits apply live, no OK button |
| Saving | Ctrl+S overwrites in place, atomically, with no prompt |
| Footprint | One small native host (Tauri), no Java, no server, no account |

Every phase below has to keep these budgets. A feature that makes the viewer slower is not done.

---

## Feature map

### Viewing and navigation

| Feature | From | Us | Notes |
| --- | --- | --- | --- |
| Fast rendering, flash-free zoom, Ctrl+wheel anchored on the pointer | Both | ✅ | PDFium (WASM) with tile reuse while zooming |
| Thumbnails, bookmarks, attachments, comments panels | Both | ✅ | Docked in the left panel |
| Find text in the document | Both | ✅ | Find and replace panel |
| Open many files: window per file | Both | 🟡 | Window per file works; switcher and Ctrl+Tab are P1 |
| Search panel: all open files or a folder, regex, wildcards, boolean, results tree | Revu | ✅ | Search tab on the left rail: this file, all open files or the file's folder; text, wildcards, regex and AND/OR/NOT; results by file and page. Every hit of the open file is highlighted in the page while the panel is open (the one you jumped to in orange). Files that are not open or in the current file's folder (the library, recent files) are not searched |
| Bulk markup from search hits (highlight, strike, redact) | Revu | ✅ | Tick hits, then highlight, underline, strike out or redact (pending until committed). Marks the hits in the open file; hits in other files are skipped and counted, so open that file to mark them |
| Print | Both | 🟡 | Uses WebView2 print; verify and harden in P1 |
| Split view and synced scroll between two documents | Revu | 🟡 | For sheet-to-sheet review. A second, read-only pane beside the viewer (rail button) follows the viewer page for page and back; the pane cannot mark up, so swap the document into the viewer to edit it. The panes have no header: one floating bar spans both (paging, rotate, zoom, link scrolling, and a menu for the second document), and a PDF dropped on either pane opens in that pane. Show difference (bar button; the ? beside it explains the colours) redraws the second pane's pages as what differs from the same page of the viewer's document as saved (red only in the viewer's, green only in the second, grey in both). Overlay pages is a separate whole-window view (see below); opening one closes the other. While linked, both panes keep the same zoom (zooming either one zooms both), and the second pane has the viewer's Ctrl+wheel zoom about the pointer and Shift or middle-mouse panning. The Markups List always describes the viewer's document and shows its file name; it closes and is greyed out in the rail while split view or overlay is open |
| Page labels (A-101, S-201) shown and editable | Both | P5 | |
| Visual Search (find every instance of a symbol) | Revu | P6 | Image matching in a worker |

### Markup

| Feature | From | Us | Notes |
| --- | --- | --- | --- |
| Highlight, underline, strikeout, squiggly | Both | ✅ | |
| Pen and highlighter pen | Both | ✅ | |
| Line type (solid and eight dash patterns), line start/end styles and a colour matrix, set before drawing and edited in the Properties panel | Both | ✅ | Pen, line, shapes |
| Sticky notes and comments | Both | ✅ | Author is the Windows user |
| Text box with font, size, colour | Both | 🟡 | Latin text only; any Windows font and non-Latin text need font embedding (P1). Text boxes and notes read upright on rotated pages (`/Rotate` 90, 180, 270) |
| Proofreading: insert and replace text | Both | ✅ | |
| Rectangle, ellipse, line, arrow, polyline, polygon | Both | ✅ | |
| Stamps and image markups | Both | ✅ | On a page turned by `/Rotate` or the viewer, an added image or stamp is turned upright as shown and saved as a plain stamp. Signatures from the Sign panel and pasted or duplicated stamps are still placed in the page's own space, so they come in sideways there |
| Signatures: draw, type or image | Both | ✅ | Certificate signing is P6 |
| Single-key tool shortcuts and tool lock | Revu | ✅ | Bare letters arm markup tools (V select, H highlight, U underline, K strikeout, P pen, I highlighter pen, T text box, Q callout, N note, R rectangle, E ellipse, L line, A arrow, Y polyline, G polygon, C cloud); Shift+letter arms measure tools (Shift+C Cloud+, Shift+L length, Shift+D line, Shift+P polylength, Shift+R arc, Shift+A area, Shift+W wall, Shift+V volume, Shift+G angle, Shift+N count). Tooltips show the key. Letters go to a focused field or menu, never to a tool. Shift+K or the lock button in the Measure panel keeps every tool armed after each markup until Esc. Keys are not yet rebindable |
| Markup model with subject, label, status, layer, custom fields | Revu | 🟡 | Subject, label, status and custom fields are in (Properties panel, Markups List, CSV/XLSX); custom field values are stored on the markup. Layer is not |
| Properties panel with live editing | Revu | ✅ | Edits apply live; undo and redo keep the measurement text in step |
| Tool Chest: saved tool presets and tool sets, import and export | Revu | P3 | Builds on the P2 markup model |
| Rich-text box, typewriter, callout with movable leader | Both | 🟡 | M1. Callouts ship as part of Cloud+ (box, bent leader, plain text); a standalone Callout tool (Q, or the Measure panel) draws one in two clicks: tip, then box, then type. Text boxes take per-run bold, italic, underline, strike, size and colour from the Properties panel; the saved file carries both `/RC` (Acrobat-style XHTML) and our own appearance stream, so other viewers show the same styling. The page shows plain text while editing, and a `/RC` written by another program is shown but not editable as rich text. Typewriter and border styles are open |
| Line endings, dimension line, arc, curve | Revu | ✅ | M2. Line start/end styles, the Length dimension line, the Curve (spline through clicked points) and the Arc (start, a point on it, end; a circular arc, Shift+R) all ship in the Measure panel; both can be reshaped by their handles and measure their length |
| Clouds (rectangle, polygon, ellipse) and Cloud+ | Revu | 🟡 | M3. Rectangle, ellipse, polygon and Cloud+ ship in the Measure panel; scallop size is Off, Small or Large in Appearance, and a cloud from Revu keeps its own size when edited here. Cloud+ is written the way Revu writes it (a four-corner cloud polygon and a callout text box, linked by `/IRT` with `/RT /Group`, `/GroupNesting` and `/ITEx /PolyText`) and drawn in three steps: drag the cloud, move to pull the leader, click to place the box and type. A saved Cloud+ reopens in the app as one grouped pair, and copy and paste keeps the pair. Open: checking a saved Cloud+ in Revu, a Tool Chest home. Acrobat has a basic cloud only |
| Image markup with border, opacity, crop, replace | Revu | ✅ | M4. Select an image markup: Properties has border width and colour, opacity, crop per side (in %) and Replace image. Crop on page puts eight drag handles on the picture with the cut-away part dimmed (Enter keeps, Esc restores, the numeric fields follow live). Each change redraws the picture and swaps in a new markup, so it shows in every viewer; the original is kept for the session only, so after a save and reopen the baked picture is the new starting point. Dragging outward to restore cropped area shows no preview until release |
| Custom and dynamic stamps (date, user, status fields) | Both | P3 | |
| Copy and paste markups across pages and files | Revu | ✅ | Ctrl+C, Ctrl+X, Ctrl+V. Pastes onto the page in view, in the same place (offset on the page it came from); a Cloud+ stays one grouped pair, stamps keep their picture. Works between files, also between app windows |
| Align, distribute, group, lock, flatten one markup | Revu | P3 | M6 |
| Layers (assign markups, show/hide, export) | Revu | P3 | Optional content groups |
| Legends (auto-built from the markups on a page) | Revu | P3 | |
| Hyperlinks and auto-linking sheet references | Revu | P5 | Revu's Batch Link |
| Remove or flatten all annotations | Both | ✅ | |
| Properties for every annotation type in the hover bar (author, subject, flags such as Locked and Print, border effect, opacity per part) | Both | P2 | Subject, label and status arrive with the markup model |
| Lock an annotation against editing or moving | Both | P3 | Part of M6 |
| Select several annotations with a lasso or Ctrl+click, edit them together | Both | P3 | |
| Set the current properties as the tool's default | Acrobat | P3 | Tool Chest |
| Callout, text box with border style and fill, typewriter | Both | 🟡 | M1. Callout tool and text box ship; border style options and typewriter are open |
| Annotation templates and a stamp library with dynamic fields | Both | P3 | |

### Markups List and review

| Feature | From | Us | Notes |
| --- | --- | --- | --- |
| Comments list | Both | 🟡 | Panel lists comments; the full grid is P2 |
| Markups List grid: group, sort, filter, show/hide columns, saved views | Revu | 🟡 | Grouping, sorting, filtering and columns work; saved views are open. The list can pop out into its own window (maximised, closes with the main window) that stays live with the viewer's document and drives it; desktop window behaviour is to be checked in `npx tauri dev` |
| Status, replies, check marks, review history | Both | 🟡 | Status is in (Markups List and Properties); replies, check marks and history are open |
| Custom columns (text, number, date, choice, yes/no, formula) | Revu | 🟡 | Text, number and choice columns: add and remove them in the column chooser, edit a cell with a double click in the list or in Properties. Number columns sum into the subtotals and totals (a comma is read as the decimal mark). The definitions live in app settings, not in the PDF; date, yes/no and formula are open |
| Subtotals and totals | Revu | 🟡 | Totals per subject and in total are in; custom subtotals are open |
| Export summary: CSV, XLSX, PDF | Both | 🟡 | CSV and XLSX work (Export menu in the list): XLSX writes numbers as numbers, bold subtotal and total rows, a frozen header and a filter. PDF summary and an option to match Revu's Markup Summary layout are open |
| Read and write Bluebeam's own markup data | Revu | P2 | Tested on a private corpus of real Revu files. The headline P2 feature |
| Import and export comments (XFDF, FDF) | Both | P2 | How a local-only app shares a review |
| Compare documents | Both | ✅ | |
| Overlay pages (file 1 in red, file 2 in blue) | Revu | ✅ | Rail button below Split view; replaces the viewer with one whole-window view of two open PDFs. The bar picks file 1 and file 2, gives each its own page control and rotation (remembered for the session), and a link toggle: linked, paging either file pages both, always page n against page n. Each page is scaled to fit file 1's frame, so an A3 sheet lands on an A4 one. Colour per file (6 colours each, swap; ink in both reads black) or the difference view (red only in file 1, green only in file 2, grey in both), with a colour-key popup (?). Fade slider, zoom (Ctrl+wheel about the pointer, Shift or middle-mouse panning, as in the viewer), nudge in 0.5 mm steps. Renders the files as saved (unsaved markups are not shown). Open: automatic alignment |

### Measurement and takeoff

| Feature | From | Us | Notes |
| --- | --- | --- | --- |
| Show the values of measurements made in Revu | Revu | ✅ | Length, polylength, area, angle and count read from `/IT`, `/Measure` and `/VP`, and written back the way Revu writes them. Revu callouts (FreeText with a leader and no `/RD`) are read from their appearance stream into vectors, so box, fill, leader and text match Revu and stay sharp at every zoom; a callout moved here keeps its leader with it. A Length from Revu keeps its leader lines, offset and caption. Each measurement shows its figure on the markup (on by default; the Measurement labels button in the page bar turns it off), and a figure another program stored in `/Contents` (for example Revu's "7.22 m") is shown as stored |
| Calibrate scale per page, preset scales, viewports with their own scale | Revu (Acrobat basic) | 🟡 | Calibrate on a known length, presets and typed ratios per page or all pages; region viewports are read but not drawn |
| Length (dimension line with arrowheads), line, polylength, curve, arc, perimeter, area | Both | ✅ | Acrobat has distance, perimeter and area only. Length is Revu's dimension line; Line is the plain line with a value. While drawing, a thin indicator line shows the live value (the closing side of an unenclosed area is dotted) and becomes the markup on completion. Drag with Area or Volume draws a rectangle (Shift: square); Shift keeps other points horizontal or vertical, also when moving a finished markup or dragging its points; Esc cancels the shape in progress, a second Esc stops the tool; a tool that ends on a click also ends on a double click, and the middle button pans with any tool armed without drawing. A Length is written the way Revu writes it (leader lines out to an offset dimension line with arrowheads and the value as a caption, `/LL` `/LLE` `/Cap` and an appearance stream, the caption turned to read upright on rotated pages), so Revu shows the same thing; select it to drag its offset handle, or set Offset, Extension and Caption in Properties. Calibrate uses the same thin indicator in purple, follows Shift, and its window can be dragged out of the way |
| Area with cutouts, volume (depth), radius, angle, diameter | Revu | 🟡 | Volume, wall height, angle and cutouts are in: select an area or volume and choose Add cutout in Properties, then draw the hole (click corners or drag a rectangle). Holes come off the area and volume and add to the perimeter, and move with the markup. Radius and diameter are not |
| Count tool with symbols | Revu | ✅ | Check mark, circle, square, cross, triangle and diamond; pick the symbol before placing or change it on a selected count. Totalled per page and subject |
| Measurement totals in the Markups List; export quantities | Revu | ✅ | Totals and CSV/XLSX export work, with Count and Angle columns; count totals ignore page units |
| Snap measuring and calibration to PDF content (endpoints, midpoints, intersections, nearest point on a line), with a snap marker and a toggle | Revu | ✅ | Reads the page's vector paths with pdf.js, cached per page; applies to every measure tool and to Calibrate. Snap toggle and per-kind switches in the Measure panel (icon buttons with hover names); hold Alt to place a point freely. The cursor is a Revu-style crosshair across the page with a glyph on the next point. Scanned pages have no vector lines to snap to |
| Spaces: named regions that group markups (rooms, zones) | Revu | P4 | |
| Sketch to scale (draw by typed length and angle) | Revu | P4 | |
| Dynamic Fill (flood-fill an area to measure it) | Revu | P6 | Raster fill in a worker |

### Pages and documents

| Feature | From | Us | Notes |
| --- | --- | --- | --- |
| Page editor: reorder, rotate, delete, extract, by drag and drop | Both | ✅ | Multi Tool works on one file; dropped files and Insert pages from a file splice in at an insertion caret (see the Organize Pages row) |
| Merge, split (by pages, size, bookmarks), reorganise | Both | ✅ | Bookmarks and form fields are not carried into a merge yet |
| Crop, watermark, page numbers | Both | ✅ | Watermark text is Latin only |
| Metadata, document info report | Both | ✅ | |
| Adobe-style Organize Pages grid: insert blank, from file, from clipboard image, replace, duplicate | Acrobat | ✅ | In the Multi Tool page editor: reorder, rotate, delete, duplicate, select by number, insert a blank page, insert pages or images from a file, drop PDFs and images between pages (one page per image), paste an image from the clipboard (Ctrl+V or the toolbar), replace the selected pages with a file. Splitting and extracting use the Split and Extract Pages tools. Open: replace by page range, fit-to-paper image sizing, a right-click menu |
| Header and footer, Bates numbering, background | Both | P5 | |
| Edit existing text | Acrobat (Revu basic) | 🟡 | PDF Text Editor works but typing is slow on dense pages (every keystroke re-renders every text overlay); fixing that comes before inline editing in the viewer with any Windows font (P5) |
| Edit, replace and move existing images | Acrobat | ✅ | In the PDF Text Editor: move and resize with handles, replace from a file, or Edit in another app, which writes the image to a scratch PNG in the temp folder, opens it in the system image editor (Paint, Photos or the user's choice) and updates the page on every save, with undo and redo and a Stop button. Cropped images cannot be replaced yet |
| Fill forms | Both | ✅ | Local: PDFium reads and fills, flatten drops `/AcroForm`. Multi-select, radio export values, MaxLen, Comb, Password and editable combos are honoured. Button actions: only Named (Print, page navigation), ResetForm and URI (after a confirm) run; JavaScript and SubmitForm never do |
| Create and edit form fields | Both | P5 | In progress: one Prepare mode on a pdf-lib field writer. No auto-detect of fields. Future work, deliberately unsupported for now: Submit-form buttons (the standard SubmitForm action sending values to a URL or email) and PDF-JavaScript calculations and formats; no PDF JavaScript runs at all, and a SubmitForm button in an existing PDF does nothing and makes no network call |
| Attachments: add, remove, extract | Both | P5 | Viewing works today |
| Compress and optimise | Both | P5 | Image recompression in a worker; no Ghostscript (AGPL) |
| OCR scanned pages | Both | 🟡 | In the PDF Text Editor, "Make text editable" reads scanned pages (and pages whose letters are outlines) with Windows' built-in OCR, offline, and keeps an invisible text layer, so a saved file is searchable. Page by page with progress and Cancel; shaded or yellowed paper is cleaned first, and sideways, upside-down and skewed pages are detected. Open: a one-click "make searchable" outside the editor, reading only a drawn box, macOS. Only languages whose Windows OCR pack is installed; handwriting and hand ticks read poorly. A 111-page signed 300 dpi scan grows from 5.5 MB to 7.1 MB |
| Edit scanned text so it passes for the original | Acrobat | 🟡 | Only the words you change are redrawn, from the scan's own letters where it has them, otherwise in the closest font with matched weight, blur and grain; covers are rebuilt from the surrounding paper. Every other word keeps its scanned pixels. Phrase search keeps working across an edit and its undo. Open: sideways lettering on drawings is matched poorly; on a crisp scan an edited line can split into several text blocks once the file is reopened |
| OCR and font choice inside the PDF Text Editor | Acrobat | ✅ | Font choice works from the installed Windows fonts (read by the Rust host, no prompt) plus the fonts in `public/fonts`; Japanese, Korean and Chinese need the Windows ones. OCR runs on Windows OCR; a page whose recognised words don't line up with the scan offers "Recognise this page again" |
| Repair a damaged PDF | Acrobat | P5 | The Repair button went with the server; rebuild client-side (rebuild the cross-reference table, drop broken objects) |
| PDF to images, images to PDF | Both | P5 | Fully client-side |
| Office to PDF and PDF to Word | Both | P5 | Through the user's installed Office (COM); Word can open PDFs |

### Security, signing and compliance

| Feature | From | Us | Notes |
| --- | --- | --- | --- |
| Password protection and permissions | Both | ✅ | |
| Remove a password: save an unprotected copy of an encrypted PDF | Both | P5 | Opening a password-protected file works today; "create unprotected copy" is to be rewired to the client-side Remove Password tool |
| Manual redaction | Both | ✅ | |
| Search and pattern redaction (phone numbers, emails, regex) | Both | ✅ | The Search panel has a shield menu of ready patterns (email, phone, card, US SSN, IBAN, date, web and IP address; tick several to search them together) that fills the regex box, and the bulk Redact button marks the ticked hits. Apply redactions burns the marks into the open file; save the file to keep them. Marks the hits in the open file only |
| Sanitise: remove scripts, embedded files, metadata, links | Acrobat | ✅ | |
| Certificate signatures from the Windows certificate store, timestamps | Both | P6 | Rust cert store plus CMS signing |
| Validate signatures | Both | P6 | |
| PDF/A conversion and validation | Acrobat | P6 | |
| Accessibility check and tagging | Acrobat | P6 | |

### Productivity and platform

| Feature | From | Us | Notes |
| --- | --- | --- | --- |
| No account, no sign-in, works offline | — | ✅ | Both competitors require a vendor account |
| Save in place, atomic write | Both | ✅ | A bottom-right toast with a spinner while saving; a failed save opens a dialog that says why (file open in another program, read-only, disk full, moved) with Try again and Save a copy. Ctrl+S works from any panel or dialog, and a press during a save runs one more save after it. Ctrl+Z / Ctrl+Y undo and redo every markup edit wherever the pointer last was |
| Unsaved-changes guard on close | Both | ✅ | Closing the viewer's file or the window with unsaved changes asks Save, Discard or Keep Working; Save closes only once the file is saved, so a cancelled Save As keeps it open. Annotation edits made in reading mode count |
| Reload when the file changes on disk | Revu | ✅ | Open files from disk are checked every 2 s and when the window regains focus. An unchanged file reloads in place with a toast; one with unsaved changes asks Keep my changes or Reload from disk. The app's own saves are not reported. A change made while the app was closed is not noticed |
| Update notice: checks GitHub for a newer release at startup and on demand | Both | ✅ | Downloads the per-user MSI in the app, then installs on the user's confirmation; "Do not remind me" opts out. Not silent: the installers are unsigned |
| File association, Jump List, taskbar buttons | Both | P1 | Per-user, no admin |
| Explorer thumbnails for PDFs on the Desktop and in any folder | Both | ✅ | A small COM thumbnail provider (`IThumbnailProvider`, `Windows.Data.Pdf`) registered by the MSI under `HKCU` in the per-user installer, so no UAC prompt. Without it only OneDrive folders show previews. Folders Explorer has already cached may need reopening |
| Set as the default PDF app | Both | ✅ | Settings, Preferences: a button opens Windows Settings on Default apps, where the user picks PDF Viewer. Windows protects that choice, so the app cannot set it silently |
| Workspace profiles (panel layout, toolbars, shortcuts) | Revu | P3 | |
| Batch: apply a tool (flatten, stamp, header, sign) to many files | Both | 🟡 | A tool starts with the file on screen; "Apply to more files…" or the Files list in the tool panel adds others. Chaining several tools (Automate) was removed on purpose |
| Document sets (a drawing package as one navigable set) | Revu | P6 | |
| Slip sheets (replace revised sheets, carry markups over) | Revu | P6 | |
| AI assistant | Acrobat | ➖ | Not without a local model; revisit later |
| macOS, web, iPad | Both | ➖ | Windows first; Tauri keeps macOS possible later |

---

## Scanned documents: open items

| Item | Worth fixing? |
| --- | --- |
| A one-click "make searchable" outside the text editor | **Yes, next.** The recognition and the text layer exist; this is mostly a button and a progress bar |
| On a crisp scan, an edited line reopens as several blocks: the typed words are saved as visible text, the rest invisible | **Yes, if lines get re-edited after saving.** Small: save typed words as a picture over invisible text, as blurry or grainy scans already do. Cost: they are a little softer at high zoom |
| Saving a 111-page scan freezes the window for about 5 s (signed files a little longer) | **Later.** Needs the export moved off the UI thread, a large change that every save goes through |
| Sideways lettering on drawings: one block per word, poor font match | **Only if drawings get edited.** Needs turned words grouped into lines before matching |
| Typed words can look a little lighter than the scan's, with a slightly wider gap after them | **Later.** Tune the weight and spacing match against more real scans |
| Reading only a drawn box (text the page pass missed) | **Later.** Useful on drawings, medium effort |
| If Cancel lands between pages, the button may hide until an unread page is scrolled to (seen in the code, not reproduced) | **No** until someone hits it |
| Recognition cannot be undone, only discarded | **No.** The layer is invisible, and Discard removes it |
| Handwriting and hand ticks read as junk; likely misreads are not underlined | **No.** Windows OCR is the limit and reports no confidence; it would take another recogniser |
| OCR on macOS | **Only if the Mac build gets users** |
| A signed scan embeds its added fonts whole, a few hundred KB, since signed saves skip font subsetting | **No.** Small next to the scan itself |
| Development builds log `useFileSelectors` errors (`useWorkbenchSave` reads the file store while rendering) | **Cheap, separate.** Not seen in release builds, which skip the check |

Not checked yet: an installed build, "Save PDF" on a file with no location on disk, "Recognise this page again", picking a language by hand, handwriting by eye, and what Acrobat says about a signature after a scan is edited.

## Housekeeping

| Item | Status | Notes |
| --- | --- | --- |
| Merge `editor/studio/` into `editor/core/` (one source tree) | **Open, next up** | 72 files exist in both trees; the app runs the studio copy and the `core` tests run the other. Merge them, move the rest of studio into core, then drop the studio-first aliasing and the two vitest projects. File-by-file plan: [developer/MERGE-STUDIO-INTO-CORE.md](developer/MERGE-STUDIO-INTO-CORE.md). Do this before the form-field and font work so neither adds new shadows |
| Rework the browser tests (`frontend/src/editor/core/tests/stubbed/`) to fit the app as it is now | Done, full run pending | Reworked on 14 December 2026; tests of removed features were deleted. Only the affected specs have been run since the last changes. Playwright uses the installed Chrome (`channel: "chrome"`) |
| Responsive layout | Open | The phone layout is gone: there is one desktop layout, both side panels retract, and below 1024px an open panel covers the page. That handles most narrow windows; expect further fixes and tweaks (toolbar and page bar at small widths, very narrow windows where both panels overlap) |

---

## Phases

Each phase ends with a usable release. Phases overlap where work is independent, but a phase's foundation lands before its features.

| Phase | Theme | Main deliverables | You can now… |
| --- | --- | --- | --- |
| **P1** | Snappy desktop core | Font embedding (`@pdf-lib/fontkit`, any Windows font, non-Latin text); Bluebeam-style search panel with bulk markup and search redaction; single-key tool shortcuts and tool lock; open-file switcher (Ctrl+Tab); reliable print; reload on external change; file association and taskbar integration; profiling on large drawing sets | Use it as your everyday PDF reader and quick-markup tool on Windows |
| **P2** | Revu-compatible review | Markup model and Properties panel (M0); read and write Bluebeam's markup data (subject, status, layer, custom columns); Markups List grid with grouping, filters, status, replies, custom columns and totals; show the values of Revu measurements; CSV/XLSX/PDF summaries; XFDF import/export and shared-folder review | Open a Revu-marked drawing set without a Revu licence, see every markup with its status and columns, reply, change status and send it back |
| **P3** | Markup Studio | Tool Chest; rich text and callouts (M1); line ends, dimensions, arcs (M2); clouds and Cloud+ (M3, shipped, Revu check open); image markups (M4, shipped); custom stamps; workspace profiles; layers; legends; overlay compare; split view; align/group/lock (M6) | Create markups the way you do in Revu |
| **P4** | Measurement and takeoff | Calibration and viewports; length, area, perimeter, volume, count, angle, radius; cutouts; Spaces; sketch to scale; quantity export | Do quantity takeoffs without a Revu licence |
| **P5** | Acrobat-class editing | Inline text editing; header/footer and Bates; page labels; hyperlinks and auto-linking; form field authoring; attachments; compress; OCR (Windows OCR, shipped in the text editor); image and Office conversion | Replace Acrobat Pro for everyday document work |
| **P6** | Trust and scale | Certificate signing, timestamps, validation; PDF/A; accessibility check; document sets and slip sheets; Visual Search; Dynamic Fill | Use it for regulated and large-project work |

### Why this order

1. **P1 first** because speed and desktop feel are what people notice in the first minute, and font embedding unblocks every text feature after it.
2. **Revu compatibility before Revu authoring tools.** Bluebeam no longer offers a free viewer, so everyone who receives Revu-marked drawings without a licence is stuck. Reading, replying to and reporting on existing markups serves them first, and it is something neither Revu nor Acrobat will give away. It also forces the markup model to match Revu's data from day one, so the P3 tools write markups Revu users can read.
3. **Markup before measurement**: measurement markups are markups with extra data. The markup model and the Markups List totals (P2) are what measurement totals are built on.
4. **Acrobat editing after Bluebeam markup**: Acrobat-style editing is better served today by alternatives, while free Revu-style markup barely exists. That gap is where this app matters most.
5. **Signing and compliance last**: they need native Windows integration (certificate store) and careful validation, and they matter most once people trust the app with real projects.

## Risks

- **Rich-text appearance streams** (P3, M1) decide whether markups look the same in Revu, Acrobat and browsers. Built for standard fonts only (WinAnsi); embedded or CJK fonts in rich boxes are not covered, so check a Revu-authored file when one is to hand.
- **Bluebeam compatibility** (P2) depends on undocumented keys. It needs a private corpus of real Revu files and their Markup Summary exports as the acceptance test.
- **Performance on drawing sets** (all phases): large-format vector sheets are the stress case. Keep a benchmark corpus and measure every phase against the budgets above.
- **Licence boundary**: features must be written fresh in `studio/` or ported from MIT code only. See [developer/FORK-FRONTEND-MAP.md](developer/FORK-FRONTEND-MAP.md).
