use crate::utils::add_log;
use serde::Serialize;
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::collections::BTreeMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use tauri::ipc::{InvokeBody, Request};

// Paths handed to the app by the OS ("open with", command line, second launch)
// that the target window has not picked up yet, keyed by window label so each
// window only ever opens the files meant for it.
static OPENED_FILES: Mutex<BTreeMap<String, Vec<String>>> = Mutex::new(BTreeMap::new());

pub fn add_opened_file(label: &str, file_path: String) {
    if let Ok(mut queues) = OPENED_FILES.lock() {
        add_log(format!("File queued for window '{}': {}", label, file_path));
        queues.entry(label.to_string()).or_default().push(file_path);
    }
}

pub fn queued_files() -> BTreeMap<String, Vec<String>> {
    OPENED_FILES.lock().map(|queues| queues.clone()).unwrap_or_default()
}

#[tauri::command]
pub fn get_opened_files(window: tauri::WebviewWindow) -> Vec<String> {
    OPENED_FILES
        .lock()
        .map(|queues| queues.get(window.label()).cloned().unwrap_or_default())
        .unwrap_or_default()
}

#[tauri::command]
pub fn clear_opened_files(window: tauri::WebviewWindow) {
    if let Ok(mut queues) = OPENED_FILES.lock() {
        queues.remove(window.label());
    }
}

// Atomically take and clear this window's queue.
// Set once the main window has collected its startup files; until then a file the OS hands over
// belongs in that window, afterwards in a window of its own.
static MAIN_WINDOW_COLLECTED: AtomicBool = AtomicBool::new(false);

#[cfg(target_os = "macos")]
pub fn main_window_collected() -> bool {
    MAIN_WINDOW_COLLECTED.load(Ordering::SeqCst)
}

#[tauri::command]
pub fn pop_opened_files(window: tauri::WebviewWindow) -> Vec<String> {
    if window.label() == crate::commands::window::MAIN_WINDOW_LABEL {
        MAIN_WINDOW_COLLECTED.store(true, Ordering::SeqCst);
    }
    OPENED_FILES
        .lock()
        .map(|mut queues| queues.remove(window.label()).unwrap_or_default())
        .unwrap_or_default()
}

#[derive(Serialize, Debug, PartialEq, Eq)]
#[serde(tag = "availability", rename_all = "camelCase")]
pub enum DiskFileState {
    #[serde(rename_all = "camelCase")]
    Present {
        size: u64,
        // Epoch ms; 0 when the platform gives no modified time.
        modified_ms: u64,
    },
    Gone,
    Unavailable,
}

#[tauri::command]
pub fn file_disk_state(path: String) -> DiskFileState {
    match std::fs::metadata(&path) {
        Ok(meta) => DiskFileState::Present {
            size: meta.len(),
            modified_ms: meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as u64)
                .unwrap_or(0),
        },
        Err(e) if e.kind() == ErrorKind::NotFound => DiskFileState::Gone,
        Err(_) => DiskFileState::Unavailable,
    }
}

// Overwrite `target` in place: write a temp file in the same folder, flush it
// to disk, then replace the target. A crash or a sync client (OneDrive,
// SharePoint) therefore never sees a half-written PDF.
pub(crate) fn replace_file(target: &Path, bytes: &[u8]) -> std::io::Result<()> {
    replace_file_staged(target, bytes).map_err(|(_, error)| error)
}

/// Which step of the replace failed. A denied rename after the temp file was written means the
/// target itself is held by someone else; a denied create means the folder is not writable.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum WriteStage {
    CreateTemp,
    Replace,
}

fn replace_file_staged(target: &Path, bytes: &[u8]) -> Result<(), (WriteStage, std::io::Error)> {
    let dir = target.parent().unwrap_or_else(|| Path::new("."));
    let name = target
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "file".to_string());
    let tmp: PathBuf = dir.join(format!(".{}.{}.tmp", name, std::process::id()));

    let mut file = std::fs::File::create(&tmp).map_err(|e| (WriteStage::CreateTemp, e))?;
    let written = file
        .write_all(bytes)
        .and_then(|_| file.sync_all())
        .map_err(|e| (WriteStage::CreateTemp, e));
    drop(file);
    let result = written.and_then(|_| std::fs::rename(&tmp, target).map_err(|e| (WriteStage::Replace, e)));

    if result.is_err() {
        let _ = std::fs::remove_file(&tmp);
    }
    result
}

/// Why a save failed, in terms the user can act on. The wording belongs to the front end.
#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum WriteErrorKind {
    /// Open in another program (a viewer, Office, a sync client), or otherwise held.
    InUse,
    ReadOnly,
    /// The folder does not let this user create files.
    PermissionDenied,
    FolderMissing,
    DiskFull,
    PathTooLong,
    NetworkUnavailable,
    Other,
}

#[derive(Serialize, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WriteError {
    pub kind: WriteErrorKind,
    /// The operating system error number, for the details line.
    pub os_code: Option<i32>,
    /// The operating system message.
    pub detail: String,
}

#[cfg(windows)]
mod os_codes {
    use super::WriteErrorKind;

    const ERROR_SHARING_VIOLATION: i32 = 32;
    const ERROR_LOCK_VIOLATION: i32 = 33;
    const ERROR_USER_MAPPED_FILE: i32 = 1224;
    const ERROR_WRITE_PROTECT: i32 = 19;
    const ERROR_DISK_FULL: i32 = 112;
    const ERROR_HANDLE_DISK_FULL: i32 = 39;
    const ERROR_FILENAME_EXCED_RANGE: i32 = 206;
    const NETWORK_CODES: [i32; 9] = [53, 55, 59, 64, 67, 121, 1222, 1231, 1232];
    const MISSING_CODES: [i32; 3] = [2, 3, 15];
    const ENOSPC: i32 = 28;
    pub const ACCESS_DENIED: i32 = 5;

    /// What a Win32 error number says about a failed save, when it says anything specific.
    pub fn kind(code: i32) -> Option<WriteErrorKind> {
        let held = code == ERROR_SHARING_VIOLATION || code == ERROR_LOCK_VIOLATION || code == ERROR_USER_MAPPED_FILE;
        Some(if held {
            WriteErrorKind::InUse
        } else if code == ERROR_WRITE_PROTECT {
            WriteErrorKind::ReadOnly
        } else if code == ERROR_DISK_FULL || code == ERROR_HANDLE_DISK_FULL || code == ENOSPC {
            WriteErrorKind::DiskFull
        } else if code == ERROR_FILENAME_EXCED_RANGE {
            WriteErrorKind::PathTooLong
        } else if NETWORK_CODES.contains(&code) {
            WriteErrorKind::NetworkUnavailable
        } else if MISSING_CODES.contains(&code) {
            WriteErrorKind::FolderMissing
        } else {
            return None;
        })
    }
}

/// errno values: the first three and `ACCESS_DENIED` are the same on macOS and Linux.
#[cfg(not(windows))]
mod os_codes {
    use super::WriteErrorKind;

    const EBUSY: i32 = 16;
    const ENOSPC: i32 = 28;
    const EROFS: i32 = 30;
    pub const ACCESS_DENIED: i32 = 13;

    #[cfg(target_os = "macos")]
    mod numbered {
        pub const ENETDOWN: i32 = 50;
        pub const ETIMEDOUT: i32 = 60;
        pub const ENAMETOOLONG: i32 = 63;
        pub const EHOSTDOWN: i32 = 64;
        pub const EDQUOT: i32 = 69;
    }
    #[cfg(target_os = "linux")]
    mod numbered {
        pub const ENETDOWN: i32 = 100;
        pub const ETIMEDOUT: i32 = 110;
        pub const ENAMETOOLONG: i32 = 36;
        pub const EHOSTDOWN: i32 = 112;
        pub const EDQUOT: i32 = 122;
    }
    use numbered::{EDQUOT, EHOSTDOWN, ENAMETOOLONG, ENETDOWN, ETIMEDOUT};

    pub fn kind(code: i32) -> Option<WriteErrorKind> {
        match code {
            EBUSY => Some(WriteErrorKind::InUse),
            EROFS => Some(WriteErrorKind::ReadOnly),
            ENOSPC | EDQUOT => Some(WriteErrorKind::DiskFull),
            ENAMETOOLONG => Some(WriteErrorKind::PathTooLong),
            ENETDOWN | EHOSTDOWN | ETIMEDOUT => Some(WriteErrorKind::NetworkUnavailable),
            _ => None,
        }
    }
}

fn is_read_only(target: &Path) -> bool {
    std::fs::metadata(target)
        .map(|m| m.permissions().readonly())
        .unwrap_or(false)
}

fn classify_write_error(stage: WriteStage, error: &std::io::Error, target: &Path) -> WriteError {
    let code = error.raw_os_error();
    let kind = match code.and_then(os_codes::kind) {
        Some(kind) => kind,
        None if error.kind() == ErrorKind::NotFound => WriteErrorKind::FolderMissing,
        None if error.kind() == ErrorKind::PermissionDenied || code == Some(os_codes::ACCESS_DENIED) => match stage {
            WriteStage::CreateTemp => WriteErrorKind::PermissionDenied,
            WriteStage::Replace if is_read_only(target) => WriteErrorKind::ReadOnly,
            // The temp file was written beside it, so the folder is writable: what refuses the
            // replace is a program holding the target open (Windows reports that as access denied).
            WriteStage::Replace => WriteErrorKind::InUse,
        },
        None => WriteErrorKind::Other,
    };
    WriteError {
        kind,
        os_code: code,
        detail: error.to_string(),
    }
}

// Raw-binary command: the body is the file bytes, the target path travels
// URL-encoded in the `x-path` header, so large PDFs never go through JSON.
#[tauri::command]
pub fn write_file_atomic(request: Request<'_>) -> Result<(), WriteError> {
    let other = |detail: &str| WriteError {
        kind: WriteErrorKind::Other,
        os_code: None,
        detail: detail.to_string(),
    };
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err(other("write_file_atomic expects a raw binary body"));
    };
    let encoded = request
        .headers()
        .get("x-path")
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| other("missing x-path header"))?;
    let path = urlencoding::decode(encoded).map_err(|e| other(&e.to_string()))?;
    let target = Path::new(path.as_ref());

    replace_file_staged(target, bytes).map_err(|(stage, e)| {
        let failure = classify_write_error(stage, &e, target);
        add_log(format!("Save failed for {} ({:?}, os error {:?}): {}", path, failure.kind, failure.os_code, e));
        failure
    })?;
    add_log(format!("Saved {} ({} bytes)", path, bytes.len()));
    Ok(())
}

// The assertions use Win32 error numbers, so they run on Windows only.
#[cfg(all(test, windows))]
mod tests {
    use super::*;

    const ERROR_SHARING_VIOLATION: i32 = 32;
    const ERROR_ACCESS_DENIED: i32 = 5;
    const ERROR_WRITE_PROTECT: i32 = 19;
    const ERROR_DISK_FULL: i32 = 112;
    const ERROR_FILENAME_EXCED_RANGE: i32 = 206;

    #[test]
    fn replace_file_overwrites_in_place_and_leaves_no_temp_file() {
        let dir = std::env::temp_dir().join(format!("pdf-viewer-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let target = dir.join("doc.pdf");
        std::fs::write(&target, b"old").unwrap();

        replace_file(&target, b"new contents").unwrap();

        assert_eq!(std::fs::read(&target).unwrap(), b"new contents");
        let leftovers = std::fs::read_dir(&dir).unwrap().count();
        assert_eq!(leftovers, 1);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    fn error(code: i32) -> std::io::Error {
        std::io::Error::from_raw_os_error(code)
    }

    #[test]
    fn a_denied_replace_of_a_writable_file_is_an_open_file() {
        let dir = std::env::temp_dir().join(format!("pdf-viewer-classify-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let target = dir.join("doc.pdf");
        std::fs::write(&target, b"old").unwrap();

        let failure = classify_write_error(WriteStage::Replace, &error(ERROR_ACCESS_DENIED), &target);
        assert_eq!(failure.kind, WriteErrorKind::InUse);

        let mut permissions = std::fs::metadata(&target).unwrap().permissions();
        permissions.set_readonly(true);
        std::fs::set_permissions(&target, permissions.clone()).unwrap();
        let failure = classify_write_error(WriteStage::Replace, &error(ERROR_ACCESS_DENIED), &target);
        assert_eq!(failure.kind, WriteErrorKind::ReadOnly);

        #[allow(clippy::permissions_set_readonly_false)]
        permissions.set_readonly(false);
        std::fs::set_permissions(&target, permissions).unwrap();
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn os_codes_map_to_the_reason_the_user_can_act_on() {
        let target = Path::new("C:/missing/doc.pdf");
        let kind = |stage, code| classify_write_error(stage, &error(code), target).kind;
        assert_eq!(kind(WriteStage::Replace, ERROR_SHARING_VIOLATION), WriteErrorKind::InUse);
        assert_eq!(kind(WriteStage::CreateTemp, ERROR_ACCESS_DENIED), WriteErrorKind::PermissionDenied);
        assert_eq!(kind(WriteStage::CreateTemp, 3), WriteErrorKind::FolderMissing);
        assert_eq!(kind(WriteStage::CreateTemp, ERROR_DISK_FULL), WriteErrorKind::DiskFull);
        assert_eq!(kind(WriteStage::CreateTemp, ERROR_FILENAME_EXCED_RANGE), WriteErrorKind::PathTooLong);
        assert_eq!(kind(WriteStage::CreateTemp, 53), WriteErrorKind::NetworkUnavailable);
        assert_eq!(kind(WriteStage::Replace, ERROR_WRITE_PROTECT), WriteErrorKind::ReadOnly);
        assert_eq!(kind(WriteStage::Replace, 9999), WriteErrorKind::Other);
    }

    #[test]
    fn disk_state_reports_gone_for_missing_file() {
        assert_eq!(
            file_disk_state("C:/definitely/not/here.pdf".to_string()),
            DiskFileState::Gone
        );
    }
}

/// A PDF sitting beside the open file.
#[derive(Serialize)]
pub struct SiblingPdf {
    pub name: String,
    pub path: String,
}

/// Lists the PDFs in the same folder as `path`, name-sorted and case-insensitive.
/// Not recursive; an unreadable folder yields an empty list rather than an error.
#[tauri::command]
pub fn list_sibling_pdfs(path: String) -> Vec<SiblingPdf> {
    let Some(dir) = Path::new(&path).parent() else {
        return Vec::new();
    };
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut pdfs: Vec<SiblingPdf> = entries
        .filter_map(Result::ok)
        .filter(|entry| entry.file_type().map(|kind| kind.is_file()).unwrap_or(false))
        .filter_map(|entry| {
            let file_path = entry.path();
            let is_pdf = file_path
                .extension()
                .and_then(|ext| ext.to_str())
                .is_some_and(|ext| ext.eq_ignore_ascii_case("pdf"));
            if !is_pdf {
                return None;
            }
            Some(SiblingPdf {
                name: entry.file_name().to_string_lossy().into_owned(),
                path: file_path.to_string_lossy().into_owned(),
            })
        })
        .collect();
    pdfs.sort_by_key(|pdf| pdf.name.to_lowercase());
    pdfs
}
