//! Native file dialogs for exporting and restoring a backup.
//!
//! Only the shipping Windows target gets the real dialog; other builds fail
//! with a readable message instead of silently doing nothing.

use std::path::PathBuf;

#[cfg(windows)]
pub fn choose_export_path(app: &tauri::AppHandle) -> Result<Option<PathBuf>, String> {
    use std::os::windows::ffi::OsStringExt;
    use tauri::Manager;
    use windows_sys::Win32::{
        Foundation::HWND,
        UI::Controls::Dialogs::{
            GetSaveFileNameW, OFN_EXPLORER, OFN_NOCHANGEDIR, OFN_OVERWRITEPROMPT,
            OFN_PATHMUSTEXIST, OPENFILENAMEW,
        },
    };

    fn wide(value: &str) -> Vec<u16> {
        value.encode_utf16().chain(std::iter::once(0)).collect()
    }

    let owner: HWND = app
        .get_webview_window("settings")
        .and_then(|window| window.hwnd().ok())
        .map(|handle| handle.0 as HWND)
        .unwrap_or(std::ptr::null_mut());
    let default_name = format!(
        "LittleTomato-backup-{}.sqlite3",
        crate::clock::local_now().date()
    );
    let mut buffer = vec![0u16; 32 * 1024];
    for (index, unit) in default_name.encode_utf16().enumerate() {
        buffer[index] = unit;
    }
    let filter = wide("SQLite 备份\0*.sqlite3\0所有文件\0*.*\0");
    let title = wide("导出小番茄备份");
    let extension = wide("sqlite3");
    let mut ofn: OPENFILENAMEW = unsafe { std::mem::zeroed() };
    ofn.lStructSize = std::mem::size_of::<OPENFILENAMEW>() as u32;
    ofn.hwndOwner = owner;
    ofn.lpstrFilter = filter.as_ptr();
    ofn.nFilterIndex = 1;
    ofn.lpstrFile = buffer.as_mut_ptr();
    ofn.nMaxFile = buffer.len() as u32;
    ofn.lpstrTitle = title.as_ptr();
    ofn.lpstrDefExt = extension.as_ptr();
    ofn.Flags = OFN_OVERWRITEPROMPT | OFN_PATHMUSTEXIST | OFN_EXPLORER | OFN_NOCHANGEDIR;
    let chosen = unsafe { GetSaveFileNameW(&mut ofn) };
    if chosen == 0 {
        // The user cancelled. A real dialog error would need
        // CommDlgExtendedError(); treating it as cancellation keeps the command
        // quiet and lets the user try again.
        return Ok(None);
    }
    let length = buffer.iter().position(|unit| *unit == 0).unwrap_or(0);
    if length == 0 {
        return Ok(None);
    }
    Ok(Some(PathBuf::from(std::ffi::OsString::from_wide(
        &buffer[..length],
    ))))
}

#[cfg(not(windows))]
pub fn choose_export_path(_: &tauri::AppHandle) -> Result<Option<PathBuf>, String> {
    Err("导出对话框仅在 Windows 上可用".into())
}

#[cfg(windows)]
pub fn choose_import_path(app: &tauri::AppHandle) -> Result<Option<PathBuf>, String> {
    use std::os::windows::ffi::OsStringExt;
    use tauri::Manager;
    use windows_sys::Win32::{
        Foundation::HWND,
        UI::Controls::Dialogs::{
            GetOpenFileNameW, OFN_EXPLORER, OFN_FILEMUSTEXIST, OFN_NOCHANGEDIR, OFN_PATHMUSTEXIST,
            OPENFILENAMEW,
        },
    };

    fn wide(value: &str) -> Vec<u16> {
        value.encode_utf16().chain(std::iter::once(0)).collect()
    }

    let owner: HWND = app
        .get_webview_window("settings")
        .and_then(|window| window.hwnd().ok())
        .map(|handle| handle.0 as HWND)
        .unwrap_or(std::ptr::null_mut());
    let mut buffer = vec![0u16; 32 * 1024];
    let filter = wide("SQLite 备份\0*.sqlite3\0所有文件\0*.*\0");
    let title = wide("选择小番茄备份");
    let mut ofn: OPENFILENAMEW = unsafe { std::mem::zeroed() };
    ofn.lStructSize = std::mem::size_of::<OPENFILENAMEW>() as u32;
    ofn.hwndOwner = owner;
    ofn.lpstrFilter = filter.as_ptr();
    ofn.nFilterIndex = 1;
    ofn.lpstrFile = buffer.as_mut_ptr();
    ofn.nMaxFile = buffer.len() as u32;
    ofn.lpstrTitle = title.as_ptr();
    ofn.Flags = OFN_FILEMUSTEXIST | OFN_PATHMUSTEXIST | OFN_EXPLORER | OFN_NOCHANGEDIR;
    let chosen = unsafe { GetOpenFileNameW(&mut ofn) };
    if chosen == 0 {
        return Ok(None);
    }
    let length = buffer.iter().position(|unit| *unit == 0).unwrap_or(0);
    if length == 0 {
        return Ok(None);
    }
    Ok(Some(PathBuf::from(std::ffi::OsString::from_wide(
        &buffer[..length],
    ))))
}

#[cfg(not(windows))]
pub fn choose_import_path(_: &tauri::AppHandle) -> Result<Option<PathBuf>, String> {
    Err("恢复对话框仅在 Windows 上可用".into())
}
