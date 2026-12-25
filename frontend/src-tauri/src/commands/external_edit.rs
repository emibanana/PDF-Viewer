use crate::utils::add_log;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, SystemTime};
use tauri::ipc::{InvokeBody, Request};

const EDIT_DIR: &str = "pdf-viewer-image-edit";

// Scratch files a crashed session left behind are swept when the next edit starts.
const STALE_AFTER: Duration = Duration::from_secs(24 * 60 * 60);

fn edit_dir() -> PathBuf {
    std::env::temp_dir().join(EDIT_DIR)
}

// Unique across processes (pid), restarts (clock) and rapid calls (counter).
fn unique_file_name(pid: u32, nanos: u128, counter: u64, extension: &str) -> String {
    format!("{pid}-{nanos:x}-{counter}.{extension}")
}

// True only for a file directly inside `dir`; `..` and nested paths are refused so
// the cleanup command can never delete anything but our own scratch files.
fn is_scratch_file(dir: &Path, path: &Path) -> bool {
    path.parent() == Some(dir)
        && path
            .file_name()
            .is_some_and(|name| !name.to_string_lossy().contains(".."))
}

fn sweep_stale(dir: &Path) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.filter_map(Result::ok) {
        let old = entry
            .metadata()
            .and_then(|meta| meta.modified())
            .ok()
            .and_then(|modified| SystemTime::now().duration_since(modified).ok())
            .is_some_and(|age| age > STALE_AFTER);
        if old {
            let _ = std::fs::remove_file(entry.path());
        }
    }
}

// The "edit" verb opens the user's chosen image editor; a type without one falls
// back to "open". The path travels in an environment variable so no quoting can
// break it.
#[cfg(windows)]
fn launch_editor(path: &Path) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    const SCRIPT: &str = "$p = $env:PDFV_EDIT_PATH; \
        try { Start-Process -FilePath $p -Verb Edit -ErrorAction Stop } \
        catch { Start-Process -FilePath $p -ErrorAction Stop }";
    let output = std::process::Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-Command", SCRIPT])
        .env("PDFV_EDIT_PATH", path)
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| e.to_string())?;
    if output.status.success() {
        Ok(())
    } else {
        Err(String::from_utf8_lossy(&output.stderr).trim().to_string())
    }
}

/// Opens `path` with macOS' `open`, in `app` when one is named, otherwise in the default app.
#[cfg(target_os = "macos")]
fn open_on_mac(path: &Path, app: Option<&str>) -> Result<(), String> {
    let mut command = std::process::Command::new("open");
    if let Some(app) = app {
        command.args(["-a", app]);
    }
    let status = command.arg(path).status().map_err(|e| e.to_string())?;
    if status.success() {
        Ok(())
    } else {
        Err(format!("open exited with {status}"))
    }
}

#[cfg(target_os = "macos")]
fn launch_editor(path: &Path) -> Result<(), String> {
    open_on_mac(path, None)
}

#[cfg(target_os = "linux")]
fn launch_editor(path: &Path) -> Result<(), String> {
    open_on_linux(path, "image/png")
}

/// `value` without the path entries inside `app_dir`; None when it has none of them.
#[cfg(target_os = "linux")]
fn without_app_dir(value: &str, app_dir: &str) -> Option<String> {
    let inside = |entry: &&str| entry.starts_with(app_dir);
    if !value.split(':').any(|entry| inside(&entry)) {
        return None;
    }
    let kept: Vec<&str> = value.split(':').filter(|entry| !inside(entry)).collect();
    Some(kept.join(":"))
}

/// Opens `path` in the default app for `mime`, or in the next one when this app is the default:
/// printing would otherwise hand the pages straight back to us.
#[cfg(target_os = "linux")]
fn open_on_linux(path: &Path, mime: &str) -> Result<(), String> {
    use gtk::gio::{self, prelude::*};

    let is_this_app = |app: &gio::AppInfo| {
        app.executable()
            .file_name()
            .is_some_and(|name| name.to_string_lossy().starts_with("PDF-Viewer"))
    };
    let app = gio::AppInfo::default_for_type(mime, false)
        .into_iter()
        .chain(gio::AppInfo::all_for_type(mime))
        .find(|app| !is_this_app(app))
        .ok_or_else(|| format!("No other app is installed for {mime}"))?;

    // An AppImage points library and plugin paths into its own mount, which breaks other programs.
    let context = gio::AppLaunchContext::new();
    if let Ok(app_dir) = std::env::var("APPDIR") {
        for (name, value) in std::env::vars_os() {
            let Some(kept) = value.to_str().and_then(|value| without_app_dir(value, &app_dir)) else {
                continue;
            };
            if kept.is_empty() {
                context.unsetenv(name);
            } else {
                context.setenv(name, kept);
            }
        }
    }
    app.launch(&[gio::File::for_path(path)], Some(&context))
        .map_err(|e| e.to_string())
}

/// Writes the raw request body to a new scratch file with `extension` in the temp folder and
/// returns its path. The caller owns the file.
fn write_scratch(request: &Request<'_>, extension: &str) -> Result<PathBuf, String> {
    static COUNTER: AtomicU64 = AtomicU64::new(0);
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("expected a raw binary body".to_string());
    };
    let dir = edit_dir();
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    sweep_stale(&dir);

    let nanos = SystemTime::now()
        .duration_since(SystemTime::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let name = unique_file_name(
        std::process::id(),
        nanos,
        COUNTER.fetch_add(1, Ordering::Relaxed),
        extension,
    );
    let path = dir.join(name);
    std::fs::write(&path, bytes).map_err(|e| e.to_string())?;
    Ok(path)
}

/// Writes the raw request body (a PNG) to a new scratch file in the temp folder,
/// opens it in the system's image editor and returns the file's path. The file is
/// removed again when the open fails; otherwise the caller owns it and must call
/// `external_edit_cleanup`.
#[tauri::command]
pub async fn external_edit_open(request: Request<'_>) -> Result<String, String> {
    let path = write_scratch(&request, "png")?;
    if let Err(e) = launch_editor(&path) {
        let _ = std::fs::remove_file(&path);
        add_log(format!("External image edit could not start: {e}"));
        return Err(e);
    }
    Ok(path.to_string_lossy().into_owned())
}

/// Opens the raw request body (a PDF) in another PDF app, where the user prints it: Preview on
/// macOS, the default PDF app on Linux. WebKit cannot print the PDF engine's hidden frame, which is
/// how printing works on Windows. The scratch file is swept after a day.
#[tauri::command]
pub async fn print_pdf_external(request: Request<'_>) -> Result<(), String> {
    let path = write_scratch(&request, "pdf")?;
    #[cfg(target_os = "macos")]
    let opened = open_on_mac(&path, Some("Preview"));
    #[cfg(target_os = "linux")]
    let opened = open_on_linux(&path, "application/pdf");
    #[cfg(windows)]
    let opened: Result<(), String> = Err("Printing through another app is not needed on Windows".to_string());
    if let Err(e) = &opened {
        let _ = std::fs::remove_file(&path);
        add_log(format!("Print could not start: {e}"));
    }
    opened
}

/// Deletes a scratch file made by `external_edit_open`; any other path is refused.
/// A file the editor still holds open stays on disk and is swept later.
#[tauri::command]
pub fn external_edit_cleanup(path: String) -> Result<(), String> {
    let path = PathBuf::from(path);
    if !is_scratch_file(&edit_dir(), &path) {
        return Err("not an image-edit scratch file".to_string());
    }
    match std::fs::remove_file(&path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn file_names_differ_by_counter_and_keep_the_extension() {
        let a = unique_file_name(10, 255, 0, "png");
        let b = unique_file_name(10, 255, 1, "png");
        assert_ne!(a, b);
        assert_eq!(a, "10-ff-0.png");
    }

    #[test]
    fn only_direct_children_of_the_scratch_folder_are_deletable() {
        let dir = edit_dir();
        assert!(is_scratch_file(&dir, &dir.join("a.png")));
        assert!(!is_scratch_file(&dir, &dir.join("sub").join("a.png")));
        assert!(!is_scratch_file(&dir, &dir.join("..").join("a.png")));
        assert!(!is_scratch_file(&dir, &std::env::temp_dir().join("a.png")));
        assert!(!is_scratch_file(&dir, &dir));
    }

    #[test]
    fn cleanup_refuses_outside_paths_and_ignores_missing_files() {
        assert!(external_edit_cleanup("C:/Windows/notepad.exe".to_string()).is_err());
        let missing = edit_dir().join("never-created.png");
        assert!(external_edit_cleanup(missing.to_string_lossy().into_owned()).is_ok());
    }
}
