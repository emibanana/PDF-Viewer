//! The fonts installed on this PC, for the PDF text editor's font picker and for embedding.
//!
//! The webview's own font listing needs a permission prompt that WebView2 may never show, so the
//! host reads the Windows font folders itself. Only files found by the last
//! [`list_installed_fonts`] call can be read back, so the id cannot reach any other file.

use std::collections::HashMap;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use serde::Serialize;
use tauri::{ipc::Response, State};

/// Largest font file handed to the page. System CJK collections are the biggest at about 30 MB.
const MAX_FONT_BYTES: u64 = 64 * 1024 * 1024;
/// A `name` table is a few kilobytes; a larger one is not a font we want to trust.
const MAX_NAME_TABLE_BYTES: u32 = 1024 * 1024;

/// Id to file for every face the last listing returned.
#[derive(Clone, Default)]
pub struct InstalledFonts(Arc<Mutex<HashMap<String, PathBuf>>>);

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct InstalledFont {
    pub id: String,
    pub family: String,
    pub full_name: String,
    pub style: String,
    pub postscript_name: String,
}

struct FaceNames {
    family: String,
    full_name: String,
    style: String,
    postscript_name: String,
}

fn be_u16(bytes: &[u8], at: usize) -> Option<u16> {
    let slice = bytes.get(at..at.checked_add(2)?)?;
    Some(u16::from_be_bytes([slice[0], slice[1]]))
}

fn be_u32(bytes: &[u8], at: usize) -> Option<u32> {
    let slice = bytes.get(at..at.checked_add(4)?)?;
    Some(u32::from_be_bytes([slice[0], slice[1], slice[2], slice[3]]))
}

fn decode_name(platform: u16, raw: &[u8]) -> String {
    if platform == 3 || platform == 0 {
        let units: Vec<u16> = raw
            .chunks_exact(2)
            .map(|pair| u16::from_be_bytes([pair[0], pair[1]]))
            .collect();
        String::from_utf16_lossy(&units)
    } else {
        raw.iter().map(|&byte| char::from(byte)).collect()
    }
}

/// The best string for a name id: Windows English first, any Windows language next, then Mac.
fn pick_name(table: &[u8], wanted: u16) -> Option<String> {
    let count = usize::from(be_u16(table, 2)?);
    let strings = usize::from(be_u16(table, 4)?);
    let mut best: Option<(u8, String)> = None;
    for index in 0..count {
        let record = 6 + index * 12;
        let platform = be_u16(table, record)?;
        let id = be_u16(table, record + 6)?;
        if id != wanted {
            continue;
        }
        let language = be_u16(table, record + 4)?;
        let length = usize::from(be_u16(table, record + 8)?);
        let offset = usize::from(be_u16(table, record + 10)?);
        let start = strings.checked_add(offset)?;
        let Some(raw) = table.get(start..start.checked_add(length)?) else {
            continue;
        };
        let rank = match (platform, language) {
            (3, 0x0409) => 3,
            (3, _) => 2,
            (1, _) => 1,
            _ => continue,
        };
        let text = decode_name(platform, raw).trim().to_string();
        if text.is_empty() || best.as_ref().is_some_and(|(held, _)| *held >= rank) {
            continue;
        }
        best = Some((rank, text));
    }
    best.map(|(_, text)| text)
}

fn names_from_table(table: &[u8]) -> Option<FaceNames> {
    let family = pick_name(table, 16).or_else(|| pick_name(table, 1))?;
    let style = pick_name(table, 17)
        .or_else(|| pick_name(table, 2))
        .unwrap_or_default();
    let full_name = pick_name(table, 4).unwrap_or_else(|| family.clone());
    let postscript_name = pick_name(table, 6).unwrap_or_default();
    Some(FaceNames {
        family,
        full_name,
        style,
        postscript_name,
    })
}

/// Reads one face's names, or None when it is not a TrueType-outline font with a `name` table.
/// PostScript-outline (`OTTO`) faces are skipped: the editor can only embed TrueType outlines.
fn read_face<R: Read + Seek>(file: &mut R, face_offset: u64) -> Option<FaceNames> {
    let mut header = [0u8; 12];
    file.seek(SeekFrom::Start(face_offset)).ok()?;
    file.read_exact(&mut header).ok()?;
    let version = be_u32(&header, 0)?;
    if version != 0x0001_0000 && &header[0..4] != b"true" {
        return None;
    }
    let tables = usize::from(be_u16(&header, 4)?);
    let mut directory = vec![0u8; tables * 16];
    file.read_exact(&mut directory).ok()?;
    for entry in directory.chunks_exact(16) {
        if &entry[0..4] != b"name" {
            continue;
        }
        let offset = be_u32(entry, 8)?;
        let length = be_u32(entry, 12)?;
        if length == 0 || length > MAX_NAME_TABLE_BYTES {
            return None;
        }
        let mut table = vec![0u8; usize::try_from(length).ok()?];
        file.seek(SeekFrom::Start(u64::from(offset))).ok()?;
        file.read_exact(&mut table).ok()?;
        return names_from_table(&table);
    }
    None
}

/// Byte offsets of every face in the file: one for a plain font, several for a collection.
fn face_offsets<R: Read + Seek>(file: &mut R) -> Option<Vec<u64>> {
    let mut tag = [0u8; 12];
    file.seek(SeekFrom::Start(0)).ok()?;
    file.read_exact(&mut tag).ok()?;
    if &tag[0..4] != b"ttcf" {
        return Some(vec![0]);
    }
    let count = be_u32(&tag, 8)?;
    if count == 0 || count > 256 {
        return None;
    }
    let mut offsets = vec![0u8; usize::try_from(count).ok()? * 4];
    file.read_exact(&mut offsets).ok()?;
    Some(
        offsets
            .chunks_exact(4)
            .map(|chunk| u64::from(u32::from_be_bytes([chunk[0], chunk[1], chunk[2], chunk[3]])))
            .collect(),
    )
}

fn is_font_file(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| {
            ["ttf", "ttc", "otf", "otc"]
                .iter()
                .any(|known| ext.eq_ignore_ascii_case(known))
        })
}

#[cfg(target_os = "macos")]
fn font_dirs() -> Vec<PathBuf> {
    let mut dirs = vec![
        PathBuf::from("/System/Library/Fonts"),
        PathBuf::from("/System/Library/Fonts/Supplemental"),
        PathBuf::from("/Library/Fonts"),
    ];
    if let Some(home) = std::env::var_os("HOME") {
        dirs.push(PathBuf::from(home).join("Library/Fonts"));
    }
    dirs
}

/// Linux sorts fonts into nested folders by format and family, so every folder is listed.
#[cfg(target_os = "linux")]
fn font_dirs() -> Vec<PathBuf> {
    let mut pending = vec![
        PathBuf::from("/usr/share/fonts"),
        PathBuf::from("/usr/local/share/fonts"),
    ];
    if let Some(home) = std::env::var_os("HOME").map(PathBuf::from) {
        pending.push(home.join(".local/share/fonts"));
        pending.push(home.join(".fonts"));
    }
    let mut dirs = Vec::new();
    while let Some(dir) = pending.pop() {
        let Ok(entries) = std::fs::read_dir(&dir) else {
            continue;
        };
        // `file_type` does not follow symlinks, so a link back up the tree cannot loop.
        pending.extend(
            entries
                .flatten()
                .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_dir()))
                .map(|entry| entry.path()),
        );
        dirs.push(dir);
    }
    dirs
}

#[cfg(windows)]
fn font_dirs() -> Vec<PathBuf> {
    let windows = std::env::var_os("WINDIR").unwrap_or_else(|| r"C:\Windows".into());
    let mut dirs = vec![PathBuf::from(windows).join("Fonts")];
    if let Some(local) = std::env::var_os("LOCALAPPDATA") {
        dirs.push(PathBuf::from(local).join(r"Microsoft\Windows\Fonts"));
    }
    dirs
}

fn scan(dirs: &[PathBuf]) -> (Vec<InstalledFont>, HashMap<String, PathBuf>) {
    let mut fonts = Vec::new();
    let mut files = HashMap::new();
    for (dir_index, dir) in dirs.iter().enumerate() {
        let Ok(entries) = std::fs::read_dir(dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if !is_font_file(&path) || entry.metadata().map_or(true, |meta| meta.len() > MAX_FONT_BYTES) {
                continue;
            }
            let Some(name) = path.file_name().and_then(|name| name.to_str()) else {
                continue;
            };
            let Ok(mut file) = File::open(&path) else {
                continue;
            };
            let Some(offsets) = face_offsets(&mut file) else {
                continue;
            };
            for (face_index, offset) in offsets.into_iter().enumerate() {
                let Some(names) = read_face(&mut file, offset) else {
                    continue;
                };
                let id = format!("{dir_index}/{name}#{face_index}");
                files.insert(id.clone(), path.clone());
                fonts.push(InstalledFont {
                    id,
                    family: names.family,
                    full_name: names.full_name,
                    style: names.style,
                    postscript_name: names.postscript_name,
                });
            }
        }
    }
    fonts.sort_by(|a, b| a.family.cmp(&b.family).then_with(|| a.style.cmp(&b.style)));
    (fonts, files)
}

/// Every TrueType face in the Windows and per-user font folders.
#[tauri::command]
pub async fn list_installed_fonts(
    state: State<'_, InstalledFonts>,
) -> Result<Vec<InstalledFont>, String> {
    let registry = Arc::clone(&state.0);
    tauri::async_runtime::spawn_blocking(move || {
        let (fonts, files) = scan(&font_dirs());
        if let Ok(mut held) = registry.lock() {
            *held = files;
        }
        fonts
    })
    .await
    .map_err(|err| err.to_string())
}

/// The whole file behind a listed face. A collection comes back whole; the page picks the face.
#[tauri::command]
pub async fn read_installed_font(
    state: State<'_, InstalledFonts>,
    id: String,
) -> Result<Response, String> {
    let path = state
        .0
        .lock()
        .map_err(|err| err.to_string())?
        .get(&id)
        .cloned()
        .ok_or_else(|| "unknown font".to_string())?;
    let bytes = tauri::async_runtime::spawn_blocking(move || std::fs::read(path))
        .await
        .map_err(|err| err.to_string())?
        .map_err(|err| err.to_string())?;
    Ok(Response::new(bytes))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    fn name_record(platform: u16, language: u16, id: u16, length: u16, offset: u16) -> Vec<u8> {
        [platform, 0, language, id, length, offset]
            .iter()
            .flat_map(|value| value.to_be_bytes())
            .collect()
    }

    fn utf16(text: &str) -> Vec<u8> {
        text.encode_utf16().flat_map(u16::to_be_bytes).collect()
    }

    fn name_table(entries: &[(u16, u16, u16, &str)]) -> Vec<u8> {
        let strings: Vec<Vec<u8>> = entries.iter().map(|e| utf16(e.3)).collect();
        let string_offset = 6 + entries.len() * 12;
        let mut table = Vec::new();
        for value in [0u16, entries.len() as u16, string_offset as u16] {
            table.extend(value.to_be_bytes());
        }
        let mut offset = 0u16;
        for (entry, text) in entries.iter().zip(&strings) {
            table.extend(name_record(entry.0, entry.1, entry.2, text.len() as u16, offset));
            offset += text.len() as u16;
        }
        for text in &strings {
            table.extend(text);
        }
        table
    }

    fn font_with_names(table: &[u8]) -> Vec<u8> {
        let mut font = Vec::new();
        font.extend(0x0001_0000u32.to_be_bytes());
        font.extend(1u16.to_be_bytes());
        font.extend([0u8; 6]);
        font.extend(b"name");
        font.extend(0u32.to_be_bytes());
        font.extend(28u32.to_be_bytes());
        font.extend((table.len() as u32).to_be_bytes());
        font.extend(table);
        font
    }

    #[test]
    fn reads_family_style_and_postscript_name() {
        let table = name_table(&[
            (3, 0x0409, 1, "Segoe UI Semibold"),
            (3, 0x0409, 2, "Regular"),
            (3, 0x0409, 4, "Segoe UI Semibold"),
            (3, 0x0409, 6, "SegoeUI-Semibold"),
            (3, 0x0409, 16, "Segoe UI"),
            (3, 0x0409, 17, "Semibold"),
        ]);
        let mut file = Cursor::new(font_with_names(&table));
        let names = read_face(&mut file, 0).expect("a face");
        assert_eq!(names.family, "Segoe UI");
        assert_eq!(names.style, "Semibold");
        assert_eq!(names.full_name, "Segoe UI Semibold");
        assert_eq!(names.postscript_name, "SegoeUI-Semibold");
    }

    #[test]
    fn prefers_english_over_other_windows_languages() {
        let table = name_table(&[(3, 0x0407, 1, "Schrift"), (3, 0x0409, 1, "Font")]);
        assert_eq!(pick_name(&table, 1).as_deref(), Some("Font"));
    }

    #[test]
    fn postscript_outline_fonts_are_skipped() {
        let mut font = font_with_names(&name_table(&[(3, 0x0409, 1, "Cff")]));
        font[0..4].copy_from_slice(b"OTTO");
        assert!(read_face(&mut Cursor::new(font), 0).is_none());
    }

    #[test]
    fn truncated_files_do_not_panic() {
        let font = font_with_names(&name_table(&[(3, 0x0409, 1, "Cut")]));
        for len in 0..font.len() {
            let mut file = Cursor::new(font[..len].to_vec());
            let _ = face_offsets(&mut file).map(|o| o.into_iter().map(|at| read_face(&mut file, at)).count());
        }
    }

    #[test]
    fn a_collection_lists_each_face_offset() {
        let mut ttc = Vec::new();
        ttc.extend(b"ttcf");
        ttc.extend(0x0001_0000u32.to_be_bytes());
        ttc.extend(2u32.to_be_bytes());
        ttc.extend(20u32.to_be_bytes());
        ttc.extend(40u32.to_be_bytes());
        assert_eq!(face_offsets(&mut Cursor::new(ttc)), Some(vec![20, 40]));
    }

    #[test]
    fn only_font_extensions_are_scanned() {
        assert!(is_font_file(Path::new("ARIAL.TTF")));
        assert!(is_font_file(Path::new("msyh.ttc")));
        assert!(!is_font_file(Path::new("vgasys.fon")));
        assert!(!is_font_file(Path::new("desktop.ini")));
    }
}
