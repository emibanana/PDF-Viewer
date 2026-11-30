use crate::commands::files::replace_file;
use crate::utils::add_log;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::Manager;

const USER_DATA_FILE: &str = "user-data.json";

// Windows can run several windows of the app at once; one writer at a time keeps
// two snapshots from interleaving their temp files.
static WRITE_LOCK: Mutex<()> = Mutex::new(());

// The per-user config folder (%APPDATA%\app.pdfviewer.desktop on Windows), the
// same folder the window-state plugin already writes to, so everything the app
// remembers about the user is in one place.
fn user_data_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join(USER_DATA_FILE))
}

/// The saved user data as JSON text, or `None` before anything was saved.
#[tauri::command]
pub fn user_data_read(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let path = user_data_path(&app)?;
    match std::fs::read_to_string(&path) {
        Ok(text) => Ok(Some(text)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

/// Replaces the saved user data with `contents`. The file is never half-written.
#[tauri::command]
pub fn user_data_write(app: tauri::AppHandle, contents: String) -> Result<(), String> {
    let path = user_data_path(&app)?;
    let _guard = WRITE_LOCK.lock().map_err(|e| e.to_string())?;
    replace_file(&path, contents.as_bytes()).map_err(|e| {
        add_log(format!("Could not save user data to {}: {}", path.display(), e));
        e.to_string()
    })
}
