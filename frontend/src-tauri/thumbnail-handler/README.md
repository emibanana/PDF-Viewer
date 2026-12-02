# PDF thumbnail provider

A small COM DLL (`IThumbnailProvider`) that gives PDFs first-page thumbnails in Explorer, on the Desktop and in any local folder. Without it only OneDrive-synced folders show previews, because OneDrive supplies them from the cloud.

## How it works

1. Explorer hands the DLL the file as an `IStream` (`IInitializeWithStream`).
2. `GetThumbnail(cx)` renders page 1 with the built-in `Windows.Data.Pdf` WinRT API, keeping the aspect ratio.
3. WIC decodes the rendered PNG to BGRA pixels, copied into an `HBITMAP` for Explorer.

Every COM method runs inside `catch_unwind`, and files over 128 MB are skipped, because the DLL runs inside Explorer.

## Registration needs no administrator rights

`../wix/thumbnail-handler.wxs` is packed into both MSIs and uses `HKMU`, which is `HKCU` in the per-user MSI and `HKLM` in the per-machine one. It registers:

- the CLSID `{6A0D9DC3-8A14-4BA9-9416-99A85C486648}` (`InprocServer32`, Apartment), and
- the thumbnail handler key `{E357FCCD-A995-4576-B01F-234630154E96}` under `.pdf` and under our ProgID `PDF Viewer.pdf`.

Uninstalling removes all of it. `DisableProcessIsolation=1` is set on the CLSID on purpose: Explorer's isolated host does not see classes registered under `HKCU` (it fails with `REGDB_E_CLASSNOTREG`), so the provider loads in the calling process.

Explorer may keep showing the old icon for folders it has already cached; reopening the folder, or signing out and in again, picks the provider up.

## Building

`frontend/scripts/build-msi.ps1` builds the DLL (`cargo build --release` here) before `tauri build`; the fragment locates `target/release/pdf_viewer_thumbnail.dll` relative to itself. To try the DLL on its own, register it under `HKCU` as above and ask the shell for a thumbnail with `IShellItemImageFactory::GetImage(..., SIIGBF_THUMBNAILONLY)`.

Windows only.
