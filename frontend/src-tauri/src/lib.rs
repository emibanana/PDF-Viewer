#[cfg(target_os = "macos")]
use tauri::AppHandle;
use tauri::Manager;
use tauri_plugin_window_state::StateFlags;

pub mod commands;
mod utils;

use commands::{
    add_opened_file, download_update, external_edit_cleanup, external_edit_open, print_pdf_external, install_update, build_main_window, clear_opened_files, file_disk_state,
    forward_files_to_window, get_desktop_os, get_opened_files, get_os_username, open_default_apps_settings, list_installed_fonts, list_sibling_pdfs, list_system_fonts, read_installed_font, InstalledFonts,
    open_in_new_window, pop_opened_files, serve_system_font, target_window_label, user_data_read, user_data_write, write_file_atomic,
    ocr_image, ocr_languages, MAIN_WINDOW_LABEL,
    focus_window, forget_window, open_or_reveal, report_open_files, reveal_open_file,
};
use utils::{add_log, get_app_logs};

// Existing file paths from command-line args (skips the executable name).
fn parse_launch_files(args: &[String]) -> Vec<String> {
    args.iter()
        .skip(1)
        .filter(|arg| std::path::Path::new(arg).exists())
        .cloned()
        .collect()
}

// URLs the webview may show: the bundled app and the dev server only.
// Anything else (file://, https://...) must never replace the app UI.
fn is_app_url(url: &tauri::Url) -> bool {
    match url.scheme() {
        "tauri" | "about" | "blob" | "data" => true,
        "http" | "https" => matches!(
            url.host_str(),
            Some("tauri.localhost") | Some("localhost") | Some("127.0.0.1")
        ),
        _ => false,
    }
}

// macOS' own Quit item terminates the process without a close request, which skips the unsaved
// changes prompt. This menu replaces it with a Quit that closes every window the normal way, and
// keeps the Edit items WKWebView needs for copy and paste to work.
#[cfg(target_os = "macos")]
fn app_menu(app: &AppHandle) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
    let quit = MenuItem::with_id(app, QUIT_MENU_ID, "Quit PDF Viewer", true, Some("CmdOrCtrl+Q"))?;
    let app_submenu = Submenu::with_items(
        app,
        "PDF Viewer",
        true,
        &[
            &PredefinedMenuItem::about(app, None, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::hide(app, None)?,
            &PredefinedMenuItem::hide_others(app, None)?,
            &PredefinedMenuItem::show_all(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &quit,
        ],
    )?;
    let edit = Submenu::with_items(
        app,
        "Edit",
        true,
        &[
            &PredefinedMenuItem::undo(app, None)?,
            &PredefinedMenuItem::redo(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::cut(app, None)?,
            &PredefinedMenuItem::copy(app, None)?,
            &PredefinedMenuItem::paste(app, None)?,
            &PredefinedMenuItem::select_all(app, None)?,
        ],
    )?;
    let view = Submenu::with_items(app, "View", true, &[&PredefinedMenuItem::fullscreen(app, None)?])?;
    let window = Submenu::with_items(
        app,
        "Window",
        true,
        &[
            &PredefinedMenuItem::minimize(app, None)?,
            &PredefinedMenuItem::maximize(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::close_window(app, None)?,
        ],
    )?;
    Menu::with_items(app, &[&app_submenu, &edit, &view, &window])
}

const QUIT_MENU_ID: &str = "quit";

/// WebKitGTK aborts at launch when its GPU renderer cannot load libGLESv2, which a system running
/// the AppImage may not have. Its other renderer does without. The library must not be bundled
/// instead: a copy that does not match the system's OpenGL libraries leaves the window blank.
#[cfg(target_os = "linux")]
fn use_basic_rendering_without_gles() {
    use std::ffi::{c_char, c_int, c_void};
    extern "C" {
        fn dlopen(filename: *const c_char, flags: c_int) -> *mut c_void;
    }
    const RTLD_LAZY: c_int = 1;
    // SAFETY: a valid C string and flag; the handle is left open for the life of the app.
    let gles = unsafe { dlopen(c"libGLESv2.so.2".as_ptr(), RTLD_LAZY) };
    if gles.is_null() {
        std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(target_os = "linux")]
    use_basic_rendering_without_gles();

    tauri::Builder::default()
        .manage(InstalledFonts::default())
        .register_uri_scheme_protocol("sysfont", |_ctx, request| serve_system_font(request))
        .plugin(
            // Dropping a file outside a dropzone makes the webview navigate to it
            // and kills the UI. Block every off-app navigation at the Rust layer.
            tauri::plugin::Builder::<tauri::Wry, ()>::new("navigation-guard")
                .on_navigation(|_webview, url| {
                    let allowed = is_app_url(url);
                    if !allowed {
                        add_log(format!("Blocked webview navigation to: {}", url));
                    }
                    allowed
                })
                .build(),
        )
        .plugin(
            tauri_plugin_log::Builder::new()
                .level(log::LevelFilter::Info)
                .build(),
        )
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(StateFlags::all())
                .build(),
        )
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            // Runs in the running instance when a second launch is attempted
            // ("open with", double-click while the app is open).
            // Each document opens in a window of its own, unless one already has it.
            let files = parse_launch_files(&args);
            if files.is_empty() {
                let label =
                    target_window_label(app).unwrap_or_else(|| MAIN_WINDOW_LABEL.to_string());
                focus_window(app, &label);
            } else {
                for file in files {
                    open_or_reveal(app, file);
                }
            }
        }))
        .on_menu_event(|app, event| {
            if event.id().0 == QUIT_MENU_ID {
                for window in app.webview_windows().into_values() {
                    let _ = window.close();
                }
            }
        })
        .setup(|app| {
            add_log("PDF Viewer starting".to_string());
            #[cfg(target_os = "macos")]
            app.set_menu(app_menu(app.handle())?)?;
            if let Err(err) = build_main_window(app.handle()) {
                add_log(format!("Failed to build main window: {}", err));
                return Err(err.into());
            }
            // Files passed on the command line at first launch load once the
            // frontend mounts and pops the queue.
            let args: Vec<String> = std::env::args().collect();
            for path in parse_launch_files(&args) {
                add_opened_file(MAIN_WINDOW_LABEL, path);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_opened_files,
            pop_opened_files,
            clear_opened_files,
            file_disk_state,
            write_file_atomic,
            open_in_new_window,
            report_open_files,
            reveal_open_file,
            get_desktop_os,
            get_os_username,
            open_default_apps_settings,
            list_system_fonts,
            list_installed_fonts,
            read_installed_font,
            get_app_logs,
            list_sibling_pdfs,
            user_data_read,
            user_data_write,
            download_update,
            install_update,
            external_edit_open,
            external_edit_cleanup,
            print_pdf_external,
            ocr_languages,
            ocr_image,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app_handle, event| {
            // macOS hands Finder's "Open With" and double-clicked files over as an event, not as
            // command-line arguments, on a cold start and while the app is running.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = &event {
                let files: Vec<String> = urls
                    .iter()
                    .filter_map(|url| url.to_file_path().ok())
                    .filter_map(|path| path.to_str().map(str::to_string))
                    .collect();
                if !files.is_empty() {
                    if commands::files::main_window_collected() {
                        // Like a second launch on Windows: each document in a window of its own.
                        for file in files {
                            open_or_reveal(app_handle, file);
                        }
                    } else {
                        forward_files_to_window(app_handle, MAIN_WINDOW_LABEL, files);
                    }
                }
            }
            if let tauri::RunEvent::WindowEvent {
                event: tauri::WindowEvent::Destroyed,
                label,
                ..
            } = &event
            {
                forget_window(label);
            }
            if let tauri::RunEvent::WindowEvent {
                event: tauri::WindowEvent::DragDrop(tauri::DragDropEvent::Drop { paths, .. }),
                label,
                ..
            } = event
            {
                let file_paths: Vec<String> = paths
                    .iter()
                    .filter_map(|p| p.to_str().map(|s| s.to_string()))
                    .collect();
                if !file_paths.is_empty() {
                    forward_files_to_window(app_handle, &label, file_paths);
                }
            }
        });
}

#[cfg(test)]
mod tests {
    use super::is_app_url;

    fn allows(raw: &str) -> bool {
        is_app_url(&tauri::Url::parse(raw).expect("valid url"))
    }

    #[test]
    fn allows_bundled_app_and_dev_server() {
        assert!(allows("tauri://localhost/index.html"));
        assert!(allows("http://tauri.localhost/"));
        assert!(allows("http://localhost:5173/"));
        assert!(allows("blob:http://localhost:5173/abc"));
        assert!(allows("about:blank"));
    }

    #[test]
    fn blocks_dropped_files_and_remote_origins() {
        assert!(!allows("file:///C:/Users/me/report.pdf"));
        assert!(!allows("https://example.com/"));
        assert!(!allows("https://localhost.evil.test/"));
    }
}
