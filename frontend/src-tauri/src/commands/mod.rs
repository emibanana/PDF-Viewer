pub mod app_update;
#[cfg(windows)]
pub mod dropped_paths;
pub mod external_edit;
pub mod files;
pub mod fonts;
pub mod installed_fonts;
pub mod ocr;
pub mod open_files;
pub mod platform;
pub mod user_data;
pub mod window;

pub use app_update::{download_update, install_update};
pub use external_edit::{external_edit_cleanup, external_edit_open, print_pdf_external};
pub use files::{
    add_opened_file, clear_opened_files, file_disk_state, get_opened_files, list_sibling_pdfs,
    pop_opened_files, write_file_atomic,
};
pub use fonts::{list_system_fonts, serve_system_font};
pub use installed_fonts::{list_installed_fonts, read_installed_font, InstalledFonts};
pub use ocr::{ocr_image, ocr_languages};
pub use open_files::{forget_window, open_or_reveal, report_open_files, reveal_open_file};
pub use platform::{get_desktop_os, get_os_username, open_default_apps_settings};
pub use user_data::{user_data_read, user_data_write};
pub use window::{
    build_main_window, focus_window, forward_files_to_window, open_in_new_window,
    target_window_label, MAIN_WINDOW_LABEL,
};
