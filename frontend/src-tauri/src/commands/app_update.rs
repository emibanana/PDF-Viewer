//! Downloads a release installer from GitHub and hands it to Windows Installer.
//!
//! The webview only names the asset; everything that decides what gets executed is checked
//! here, because a compromised page must not be able to run arbitrary files or fetch arbitrary
//! URLs. Downloads go through the `curl.exe` that ships with Windows 10 1803+ (Schannel TLS, the
//! system proxy and certificate store) rather than a bundled HTTP client with its own TLS stack.

use crate::utils::add_log;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

/// Event the page listens to for download progress.
const PROGRESS_EVENT: &str = "app-update-progress";

/// Only assets of this repository's releases may be downloaded.
const RELEASE_URL_PREFIX: &str = "https://github.com/emibanana/PDF-Viewer/releases/download/";

const UPDATE_DIR_NAME: &str = "PDF-Viewer-update";

const POLL_INTERVAL: Duration = Duration::from_millis(250);

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DownloadProgress {
    received: u64,
}

fn update_dir() -> PathBuf {
    std::env::temp_dir().join(UPDATE_DIR_NAME)
}

/// The installer's file name when `url` is a release asset of this repository and the name is a
/// plain `.msi` name (no separators, no traversal).
fn installer_file_name(url: &str) -> Result<String, String> {
    let rest = url
        .strip_prefix(RELEASE_URL_PREFIX)
        .ok_or_else(|| "The installer is not hosted on this app's GitHub releases".to_string())?;
    let mut parts = rest.split('/');
    let (Some(_tag), Some(name), None) = (parts.next(), parts.next(), parts.next()) else {
        return Err("Unexpected installer URL".to_string());
    };
    let plain = !name.is_empty()
        && name.to_ascii_lowercase().ends_with(".msi")
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
        && !name.contains("..");
    if plain {
        Ok(name.to_string())
    } else {
        Err("Unexpected installer file name".to_string())
    }
}

fn sha256_hex(path: &Path) -> std::io::Result<String> {
    let mut file = std::fs::File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; 1 << 16];
    loop {
        let read = file.read(&mut buffer)?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }
    Ok(hasher
        .finalize()
        .iter()
        .map(|byte| format!("{:02x}", byte))
        .collect())
}

fn curl_path() -> PathBuf {
    let root = std::env::var_os("SystemRoot").unwrap_or_else(|| "C:\\Windows".into());
    PathBuf::from(root).join("System32").join("curl.exe")
}

#[cfg(windows)]
fn without_console(command: &mut Command) -> &mut Command {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    command.creation_flags(CREATE_NO_WINDOW)
}

#[cfg(not(windows))]
fn without_console(command: &mut Command) -> &mut Command {
    command
}

fn download_blocking(
    app: &AppHandle,
    url: &str,
    expected_size: Option<u64>,
    expected_sha256: Option<String>,
) -> Result<PathBuf, String> {
    let name = installer_file_name(url)?;
    let dir = update_dir();
    // Earlier downloads are stale the moment a new one starts; the folder is ours alone.
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let target = dir.join(&name);
    let partial = dir.join(format!("{}.part", name));

    let mut command = Command::new(curl_path());
    without_console(&mut command)
        .args([
            "--location",
            "--fail",
            "--silent",
            "--show-error",
            "--proto",
            "=https",
            "--proto-redir",
            "=https",
            "--max-redirs",
            "5",
            "--connect-timeout",
            "20",
            "--output",
        ])
        .arg(&partial)
        .arg(url)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped());
    let mut child = command
        .spawn()
        .map_err(|e| format!("Could not start the downloader: {}", e))?;

    let mut last_reported = u64::MAX;
    let status = loop {
        match child.try_wait().map_err(|e| e.to_string())? {
            Some(status) => break status,
            None => {
                let received = std::fs::metadata(&partial).map(|m| m.len()).unwrap_or(0);
                if received != last_reported {
                    last_reported = received;
                    let _ = app.emit(PROGRESS_EVENT, DownloadProgress { received });
                }
                std::thread::sleep(POLL_INTERVAL);
            }
        }
    };

    if !status.success() {
        let mut message = String::new();
        if let Some(mut stderr) = child.stderr.take() {
            let _ = stderr.read_to_string(&mut message);
        }
        let _ = std::fs::remove_file(&partial);
        return Err(format!("Download failed: {}", message.trim()));
    }

    let size = std::fs::metadata(&partial).map_err(|e| e.to_string())?.len();
    let verified = (|| {
        if expected_size.is_some_and(|expected| expected != size) {
            return Err("The downloaded installer has the wrong size".to_string());
        }
        if let Some(expected) = expected_sha256 {
            let actual = sha256_hex(&partial).map_err(|e| e.to_string())?;
            if !actual.eq_ignore_ascii_case(expected.trim()) {
                return Err("The downloaded installer failed its checksum".to_string());
            }
        }
        Ok(())
    })();
    if let Err(err) = verified {
        let _ = std::fs::remove_file(&partial);
        return Err(err);
    }

    std::fs::rename(&partial, &target).map_err(|e| e.to_string())?;
    let _ = app.emit(PROGRESS_EVENT, DownloadProgress { received: size });
    add_log(format!("Update installer downloaded to {}", target.display()));
    Ok(target)
}

/// Downloads the release asset at `url` into a temp folder and returns the installer's path.
/// `expected_size` and `expected_sha256` (hex) come from the GitHub release data; when given, a
/// mismatch deletes the download and fails. Emits `app-update-progress` while running.
#[tauri::command]
pub async fn download_update(
    app: AppHandle,
    url: String,
    expected_size: Option<u64>,
    expected_sha256: Option<String>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        download_blocking(&app, &url, expected_size, expected_sha256)
    })
    .await
    .map_err(|e| e.to_string())?
    .map(|path| path.to_string_lossy().into_owned())
    .inspect_err(|err| add_log(format!("Update download failed: {}", err)))
}

/// `canonicalize` returns `\\?\C:\...` on Windows, which msiexec cannot open ("This installation
/// package could not be opened"), so the path handed to it must be the plain drive form. UNC
/// verbatim paths (`\\?\UNC\...`) are left alone: they have no drive form.
fn without_verbatim_prefix(path: &Path) -> PathBuf {
    match path.to_str().and_then(|s| s.strip_prefix(r"\\?\")) {
        Some(rest) if !rest.starts_with("UNC\\") => PathBuf::from(rest),
        _ => path.to_path_buf(),
    }
}

/// Starts the downloaded installer, then asks every window to close through the normal close
/// path, so a window with unsaved changes still asks before it goes. `path` must be a `.msi` that
/// `download_update` left in the update folder.
#[tauri::command]
pub fn install_update(app: AppHandle, path: String) -> Result<(), String> {
    let installer = PathBuf::from(&path)
        .canonicalize()
        .map_err(|e| e.to_string())?;
    let dir = update_dir().canonicalize().map_err(|e| e.to_string())?;
    let is_msi = installer
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("msi"));
    if !installer.starts_with(&dir) || !is_msi {
        return Err("Not a downloaded update installer".to_string());
    }

    let mut command = Command::new("msiexec.exe");
    command
        .arg("/i")
        .arg(without_verbatim_prefix(&installer))
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    command
        .spawn()
        .map_err(|e| format!("Could not start the installer: {}", e))?;
    add_log(format!("Update installer started: {}", installer.display()));

    for window in app.webview_windows().into_values() {
        let _ = window.close();
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    const GOOD: &str =
        "https://github.com/emibanana/PDF-Viewer/releases/download/v0.2.11/PDF-Viewer_0.2.11_x64_user.msi";

    #[test]
    fn accepts_this_repositorys_msi_assets() {
        assert_eq!(
            installer_file_name(GOOD).unwrap(),
            "PDF-Viewer_0.2.11_x64_user.msi"
        );
    }

    #[test]
    fn rejects_other_hosts_repositories_and_file_types() {
        for url in [
            "https://evil.example/emibanana/PDF-Viewer/releases/download/v1/a.msi",
            "http://github.com/emibanana/PDF-Viewer/releases/download/v1/a.msi",
            "https://github.com/someone/else/releases/download/v1/a.msi",
            "https://github.com/emibanana/PDF-Viewer/releases/download/v1/a.exe",
            "https://github.com/emibanana/PDF-Viewer/releases/download/v1/sub/a.msi",
            "https://github.com/emibanana/PDF-Viewer/releases/download/v1/..%5Ca.msi",
            "https://github.com/emibanana/PDF-Viewer/releases/download/v1/",
            "https://github.com/emibanana/PDF-Viewer/releases/download/a.msi",
        ] {
            assert!(installer_file_name(url).is_err(), "{url}");
        }
    }

    #[test]
    fn strips_the_verbatim_prefix_msiexec_cannot_open() {
        assert_eq!(
            without_verbatim_prefix(Path::new(r"\\?\C:\Temp\a.msi")),
            PathBuf::from(r"C:\Temp\a.msi")
        );
        assert_eq!(
            without_verbatim_prefix(Path::new(r"C:\Temp\a.msi")),
            PathBuf::from(r"C:\Temp\a.msi")
        );
        assert_eq!(
            without_verbatim_prefix(Path::new(r"\\?\UNC\host\share\a.msi")),
            PathBuf::from(r"\\?\UNC\host\share\a.msi")
        );
    }

    #[test]
    fn sha256_matches_a_known_digest() {
        let path = std::env::temp_dir().join(format!("pdfv-sha-{}.bin", std::process::id()));
        std::fs::write(&path, b"abc").unwrap();
        assert_eq!(
            sha256_hex(&path).unwrap(),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        std::fs::remove_file(&path).unwrap();
    }
}
