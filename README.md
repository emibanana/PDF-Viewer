# PDF Viewer

<div align="center">

**A fast, lightweight, simple, free and open-source PDF markup and editing app.**

<img src="docs/brand/replaces.svg" alt="Adobe Acrobat Pro and Bluebeam Revu crossed out: PDF Viewer is free and open source" width="640">

### PDF tools shall be free for everyone.

The goal is to fully replace **Adobe Acrobat Pro** and **Bluebeam Revu** with 1:1 feature parity: no subscription, no licence, no account.

<sub>Adobe, Acrobat, Bluebeam and Revu are trademarks of their respective owners, shown only to say what this app replaces. This project is not affiliated with or endorsed by either company.</sub>

</div>

![PDF Viewer showing an architectural floor plan at 218% zoom, with recent files and the other drawings in the same folder in the left panel](docs/screenshots/viewer.png)

**Scans become editable.** One click reads a scanned document, offline, and your changes are matched to the page's own lettering, ink and paper.

![Measuring a drawing: length, area, count and angle markups with value labels, the Measure panel with the page scale, and the Markups List with totals](docs/screenshots/measure-markups.png)

### This app is made purposely with no name

Fully open source, no brand, no login required

## Feature comparisons

| Feature | PDF Viewer | Open PDF Studio | Bluebeam Revu | Acrobat Pro |
| --- | :---: | :---: | :---: | :---: |
| **Price** | Free | Free | Paid subscription | Paid subscription |
| **Platforms** | Windows, macOS, Linux | Windows, macOS, Linux, Android, web | Windows, plus web and iPad | Windows, macOS, web, mobile |
| _Freedom and footprint_ | | | | |
| Open source | ✅ | ✅ | ❌ | ❌ |
| No account or sign-in | ✅ | ✅ | ❌ | ❌ |
| Works fully offline, no licence check or cloud features | ✅ | ✅ | 🟡 | 🟡 |
| Installs without admin rights | ✅ | ✅ | ❌ | ❌ |
| Booklet, side-stitch and duplex-scan page reordering | ✅ | ❌ | ❌ | 🟡 |
| Review Revu markups (status, columns, measurements) without a Revu licence | 🟡 | 🟡 | ❌ | 🟡 |
| _Viewing_ | | | | |
| Fast viewer, thumbnails, bookmarks, text search | ✅ | ✅ | ✅ | ✅ |
| Search across files with bulk markup from results | ✅ | ❌ | ✅ | 🟡 |
| Visual (symbol) search | 🗺️ | ✅ | ✅ | ❌ |
| _Markup_ | | | | |
| Text markup, pen, notes, shapes, stamps, signatures | ✅ | ✅ | ✅ | ✅ |
| Text boxes and proofreading marks | ✅ | 🟡 | ✅ | ✅ |
| Line type, line endings and a colour palette for pen, lines and shapes | ✅ | 🟡 | ✅ | ✅ |
| Callouts, clouds and Cloud+ | 🟡 | ✅ | ✅ | 🟡 |
| Tool Chest of reusable markup tools | 🗺️ | 🟡 | ✅ | ❌ |
| Live properties panel and single-key tool shortcuts | ✅ | ✅ | ✅ | 🟡 |
| Layers and legends | 🗺️ | 🟡 | ✅ | 🟡 |
| Markups List with status, custom columns and CSV/XLSX export | ✅ | 🟡 | ✅ | 🟡 |
| _Measurement_ | | | | |
| Calibrated length (Revu-style dimension line with leaders, offset and caption), line, perimeter and area, drawn with a live indicator, drag-a-rectangle area and Shift for orthogonal | ✅ | ✅ | ✅ | 🟡 |
| Count, volume, cutouts and quantity totals | ✅ | 🟡 | ✅ | ❌ |
| _Review_ | | | | |
| Compare documents | ✅ | ✅ | ✅ | ✅ |
| Overlay pages | ✅ | ✅ | ✅ | ❌ |
| Import and export comments (XFDF/FDF) | 🗺️ | ✅ | ✅ | ✅ |
| Real-time cloud collaboration | ➖ | 🟡 | ✅ | ✅ |
| _Pages and editing_ | | | | |
| Merge, split, reorder, rotate, extract, crop | ✅ | ✅ | ✅ | ✅ |
| Organize Pages: insert blank, files, images and clipboard pictures; replace; duplicate | ✅ | ✅ | ✅ | ✅ |
| Watermark and page numbers | ✅ | ✅ | ✅ | ✅ |
| Headers, footers and Bates numbering | 🗺️ | 🟡 | 🟡 | ✅ |
| Edit existing text and images (replace, move, edit in your image editor) | 🟡 | 🟡 | 🟡 | ✅ |
| Fill forms (AcroForm): text, checkboxes, radios, dropdowns, lists | ✅ | ✅ | ✅ | ✅ |
| Fill XFA forms | ❌ | ✅ | ❌ | ✅ |
| Prepare forms: create and edit text, checkbox, radio, dropdown and button fields | 🗺️ | 🟡 | ✅ | ✅ |
| Field validation, calculations and JavaScript actions | ❌ | 🟡 | 🟡 | ✅ |
| OCR scanned documents (offline, makes them searchable and editable) | ✅ | ✅ | ✅ | ✅ |
| Edit scanned text matched to the scan's font, ink and paper grain | 🟡 | ❌ | ❌ | ✅ |
| Compress and optimise | 🗺️ | ✅ | ✅ | ✅ |
| Office to PDF and PDF to Word | 🗺️ | 🟡 | 🟡 | ✅ |
| _Security_ | | | | |
| Passwords and permissions | ✅ | ✅ | ✅ | ✅ |
| Redaction | ✅ | ✅ | ✅ | ✅ |
| Certificate digital signatures | 🗺️ | ✅ | ✅ | ✅ |

✅ available · 🟡 partial · 🗺️ on our [roadmap](docs/ROADMAP.md) · ❌ not offered · ➖ not planned (needs a server)

Competitor columns reflect Bluebeam Revu 21 (Complete), Adobe Acrobat Pro and [Open PDF Studio](https://github.com/OpenAEC-Foundation/open-pdf-studio) (a free, open-source PDF editor for drawings, LGPL-3.0) as publicly described in late 2026, the last from its README and feature list; check the vendors' and project's own pages for current details. Open PDF Studio's desktop-only features (OCR, compression, signatures, protection) are counted as available. Acrobat's 🟡 for page reordering is booklet printing only, and for Revu markups it is Acrobat showing them as ordinary comments. PDF Viewer is not affiliated with Bluebeam, Adobe or the OpenAEC Foundation, and their names are trademarks of their owners.

## Roadmap

| Phase | Theme | Highlights |
| --- | --- | --- |
| **P1** | Snappy desktop core | Any Windows font and non-Latin text, Bluebeam-style search panel, single-key tools, file switcher, print, file association |
| **P2** | Revu-compatible review | Read and reply to Bluebeam markups, Markups List with status, custom columns and totals, Revu measurement values, CSV/XLSX summaries, XFDF review |
| **P3** | Markup Studio | Tool Chest, properties panel, rich text and callouts, clouds and Cloud+, dimension lines, custom stamps, layers, overlay |
| **P4** | Measurement and takeoff | Calibration, length, area, volume, count, cutouts, snapping, quantity export |
| **P5** | Acrobat-class editing | Inline text editing, headers and Bates, forms, OCR (shipped), compress, Office conversion |
| **P6** | Trust and scale | Certificate signing, PDF/A, accessibility, document sets, Visual Search |

The full feature-by-feature map is in [docs/ROADMAP.md](docs/ROADMAP.md).

## Install

1. Download the latest `PDF-Viewer_<version>_x64_user.msi` from the [Releases page](https://github.com/emibanana/PDF-Viewer/releases). To install for all users on the computer, choose `_x64_system.msi` instead.
2. Run it. The `_user.msi` installs for your Windows user only, so no admin rights are needed; the `_system.msi` asks for them.
3. Start **PDF Viewer** from the Start menu, or right-click a PDF and choose **Open with**.

Needs Windows 10 or 11 (64-bit) with the Microsoft Edge WebView2 runtime, which Windows 11 and up-to-date Windows 10 already have.

The installer is not code-signed yet, so Windows SmartScreen may warn you the first time. Choose **More info**, then **Run anyway**.

**macOS (13 or newer):** the `PDF-Viewer_<version>_macos_universal.dmg` from the release runs on Apple Silicon and Intel. It is not notarized: on macOS 15 open it once, then allow it under System Settings > Privacy & Security > Open Anyway (earlier versions: right-click the app, then Open). Some things differ from Windows: Print opens the pages in Preview (press Cmd+P there), updates are a download of the new .dmg, there is no text recognition (OCR) for scans yet, and there is no in-app default-app setting.

**Linux (64-bit Intel/AMD):** on Ubuntu 22.04, Debian 12 or newer, download `PDF-Viewer_<version>_linux_x64.deb` and install it with `sudo apt install ./PDF-Viewer_<version>_linux_x64.deb`. On other distributions use the `.AppImage`: allow it to run as a program (`chmod +x`), then open it. Some things differ from Windows: Print opens the pages in your other PDF app to print from there, updates are a download from the Releases page, there is no text recognition (OCR) for scans yet, and there is no in-app default-app setting.

Your settings and saved signatures are kept in one file, `user-data.json`, in `%APPDATA%\app.pdfviewer.desktop` on Windows and `~/.config/app.pdfviewer.desktop` on Linux.

## For contributors

### Build from source

You need:

- Node.js 20 or newer (with npm)
- Rust, installed with [rustup](https://rustup.rs) (stable, MSVC target)
- Microsoft C++ build tools, either of:
  - Visual Studio Build Tools with the "Desktop development with C++" workload, or
  - nothing at all: `dev-env.ps1` (loaded by the build scripts) installs a per-user MSVC to `%USERPROFILE%\tools\msvc` on first use, no admin needed (requires Python once)
- PowerShell (not Git Bash: its GNU `link` shadows the MSVC linker)

To build the installer and install it in one step, double-click **`Build and Install.cmd`** at the repo root. It writes two MSIs to `frontend/src-tauri/target/release/bundle/msi/`: `PDF-Viewer_<version>_x64_user.msi` (current user only, no admin prompt) and `PDF-Viewer_<version>_x64_system.msi` (all users, asks for admin), then launches the per-user one. `frontend/scripts/build-msi.ps1 -Scope user|system` builds just one.

To run the app while developing, from `frontend/`:

```powershell
npm ci
npx tauri dev
```

- Keep the npm `@tauri-apps/*` packages on the same major/minor as the Rust `tauri` crates.
- Avoid a blanket `cargo update`; it can pull in duplicate `webview2-com-sys` versions that break the build.

### Checks and tools

| Command (from `frontend/`) | What it does |
| --- | --- |
| `npx tsc --noEmit -p tsconfig.studio.vite.json` | Typecheck the app |
| `npx oxlint --config oxlint.config.ts --max-warnings=0` | Lint |
| `npx vitest run --project core --project studio` | Unit tests |
| `cargo test` (in `frontend/src-tauri`) | Rust host tests |
| `python scripts/studio/gen-brand.py` | Regenerate every logo and icon from `studio/assets/brand/mark.svg` |
| `node scripts/studio/rebrand-locales.mjs` | Re-apply the product name to the locale files |

| Path | What |
| --- | --- |
| `frontend/src/editor/studio/` | Our UI layer. A file here with the same path as one in `core/` replaces it in our build |
| `frontend/src-tauri/` | Rust host: window, file open and save, single instance, Windows fonts |
| `frontend/scripts/studio/` | Brand and locale tooling |
| `frontend/src/editor/core/` | The editor UI: viewer, page editor, file workbench, shared components. Began as Stirling-PDF code (MIT), now maintained here |

Start with [AGENTS.md](AGENTS.md) and [docs/developer/FORK-FRONTEND-MAP.md](docs/developer/FORK-FRONTEND-MAP.md) for how the layers fit together. `main` is the product branch.

## Licence

PDF Viewer is MIT licensed. The upstream directories that carried the restrictive Stirling PDF User License (`frontend/src/editor/{desktop,proprietary,cloud,saas}` and `frontend/src/processor`) have been deleted, and this product contains no code from them.
