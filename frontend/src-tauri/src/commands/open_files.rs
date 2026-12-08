// Which files each window has open, so opening one again brings that window forward instead of
// loading a second copy. Windows report their own list; the OS-open paths still queued for a
// window count too, since it is about to have them.

use crate::commands::files::queued_files;
use crate::commands::window::{focus_window, open_in_new_window};
use crate::utils::add_log;
use std::collections::BTreeMap;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, EventTarget, WebviewWindow};

static OPEN_FILES: Mutex<BTreeMap<String, Vec<String>>> = Mutex::new(BTreeMap::new());

const ALREADY_OPEN_EVENT: &str = "file-already-open";

// One file has many spellings (case, short names, `..`), so paths are compared resolved.
fn identity(path: &str) -> String {
    let resolved = std::fs::canonicalize(path)
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_else(|_| path.to_string());
    if cfg!(any(windows, target_os = "macos")) {
        resolved.to_lowercase()
    } else {
        resolved
    }
}

// The window holding `path`, with the path spelled as that window knows it.
fn holder(
    open: &BTreeMap<String, Vec<String>>,
    path: &str,
    except: Option<&str>,
) -> Option<(String, String)> {
    let wanted = identity(path);
    open.iter()
        .filter(|(label, _)| Some(label.as_str()) != except)
        .find_map(|(label, paths)| {
            paths
                .iter()
                .find(|p| identity(p) == wanted)
                .map(|p| (label.clone(), p.clone()))
        })
}

// Brings forward the window that has `path` open and tells it to offer the choices.
fn reveal(app: &AppHandle, path: &str, except: Option<&str>) -> bool {
    let found = OPEN_FILES
        .lock()
        .ok()
        .and_then(|open| holder(&open, path, except))
        .or_else(|| holder(&queued_files(), path, except));
    let Some((label, known)) = found else {
        return false;
    };
    if !focus_window(app, &label) {
        forget_window(&label);
        return false;
    }
    let _ = app.emit_to(
        EventTarget::webview_window(label.as_str()),
        ALREADY_OPEN_EVENT,
        known,
    );
    true
}

/// A file the OS asked to open while the app is running.
pub fn open_or_reveal(app: &AppHandle, path: String) {
    if reveal(app, &path, None) {
        return;
    }
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        if let Err(err) = open_in_new_window(handle, vec![path]).await {
            add_log(format!("Could not open a window for a file: {}", err));
        }
    });
}

pub fn forget_window(label: &str) {
    if let Ok(mut open) = OPEN_FILES.lock() {
        open.remove(label);
    }
}

#[tauri::command]
pub fn report_open_files(window: WebviewWindow, paths: Vec<String>) {
    if let Ok(mut open) = OPEN_FILES.lock() {
        open.insert(window.label().to_string(), paths);
    }
}

/// True when another window has `path` open; it is brought forward.
#[tauri::command]
pub async fn reveal_open_file(app: AppHandle, window: WebviewWindow, path: String) -> bool {
    reveal(&app, &path, Some(window.label()))
}

#[cfg(test)]
mod tests {
    use super::holder;
    use std::collections::BTreeMap;

    fn open() -> BTreeMap<String, Vec<String>> {
        BTreeMap::from([
            ("main".to_string(), vec!["/docs/Plan.pdf".to_string()]),
            ("main-2".to_string(), vec!["/docs/other.pdf".to_string()]),
        ])
    }

    #[test]
    fn finds_the_window_holding_a_file() {
        let found = holder(&open(), "/docs/other.pdf", None);
        assert_eq!(found, Some(("main-2".into(), "/docs/other.pdf".into())));
    }

    #[test]
    fn skips_the_asking_window_and_unknown_files() {
        assert_eq!(holder(&open(), "/docs/other.pdf", Some("main-2")), None);
        assert_eq!(holder(&open(), "/docs/missing.pdf", None), None);
    }
}
