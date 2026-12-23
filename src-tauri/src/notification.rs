//! Best-effort Windows toast delivery for the hidden-pet reminder.
//!
//! The standard strategy is silent unless the user turned the reminder sound
//! on. Delivery is deliberately fallible: the reminder stays pending in the
//! database, so a rejected or unavailable toast is handled in the pet window
//! instead of being lost.
use crate::{commands, reminder, timer::Phase};

/// Windows identity for our toasts. An unpackaged app must register this
/// AppUserModelID, otherwise the toast has nowhere to come from.
pub const APP_ID: &str = "LittleTomato.DesktopPet";
const APP_NAME: &str = "小番茄";

#[cfg(windows)]
mod platform {
    use super::*;
    use std::sync::Once;
    use tauri::Emitter;
    use tauri_winrt_notification::{Sound, Toast};
    use windows_sys::Win32::{
        System::Registry::{
            HKEY, HKEY_CURRENT_USER, KEY_WRITE, REG_OPTION_NON_VOLATILE, REG_SZ, RegCloseKey,
            RegCreateKeyExW, RegSetValueExW,
        },
        UI::Shell::SetCurrentProcessExplicitAppUserModelID,
    };

    static REGISTER: Once = Once::new();
    fn wide(value: &str) -> Vec<u16> {
        value.encode_utf16().chain(std::iter::once(0)).collect()
    }
    fn set_string(key: HKEY, name: &str, value: &str) {
        let name = wide(name);
        let value = wide(value);
        unsafe {
            RegSetValueExW(
                key,
                name.as_ptr(),
                0,
                REG_SZ,
                value.as_ptr().cast::<u8>(),
                (value.len() * 2) as u32,
            );
        }
    }

    /// Teach Windows who we are, once per process. A portable build has no
    /// installer, so the toast identity lives in the current user's registry.
    pub fn register_identity() {
        REGISTER.call_once(|| unsafe {
            let app_id = wide(APP_ID);
            SetCurrentProcessExplicitAppUserModelID(app_id.as_ptr());
            let subkey = wide(&format!("SOFTWARE\\Classes\\AppUserModelId\\{APP_ID}"));
            let mut key: HKEY = std::ptr::null_mut();
            // ERROR_SUCCESS is zero.
            if RegCreateKeyExW(
                HKEY_CURRENT_USER,
                subkey.as_ptr(),
                0,
                std::ptr::null(),
                REG_OPTION_NON_VOLATILE,
                KEY_WRITE,
                std::ptr::null(),
                &mut key,
                std::ptr::null_mut(),
            ) != 0
            {
                eprintln!("Little Tomato could not register its notification identity");
                return;
            }
            set_string(key, "DisplayName", APP_NAME);
            set_string(key, "IconBackgroundColor", "0");
            RegCloseKey(key);
        });
    }

    pub fn send(
        app: &tauri::AppHandle,
        phase: Phase,
        attempt: u32,
        sound: bool,
    ) -> Result<(), String> {
        register_identity();
        let handle = app.clone();
        Toast::new(APP_ID)
            .title(reminder::notification_title())
            .text1(reminder::notification_body(phase, attempt))
            .sound(if sound { Some(Sound::Default) } else { None })
            .on_activated(move |_| {
                let handle = handle.clone();
                // Activation arrives on a WinRT thread; window work belongs to
                // the UI thread, and a full-screen app must not be interrupted.
                let _ = handle.clone().run_on_main_thread(move || {
                    if crate::windows::fullscreen_holds_reminders() {
                        return;
                    }
                    // Reveal the reminder before the window comes back: the pet may
                    // still be in the tray when the shell reactivates it.
                    if let Some(view) = commands::current_reminder(&handle) {
                        let _ = handle.emit("reminder-due", view);
                    }
                    crate::windows::reveal(&handle);
                });
                Ok(())
            })
            .show()
            .map_err(|error| error.to_string())
    }
}

#[cfg(windows)]
pub use platform::{register_identity, send};

#[cfg(not(windows))]
pub fn register_identity() {}
#[cfg(not(windows))]
pub fn send(_: &tauri::AppHandle, _: Phase, _: u32, _: bool) -> Result<(), String> {
    Err("系统通知仅在 Windows 上可用".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn strategy_stays_soundless_and_gentle() {
        let focus = reminder::notification_body(Phase::Focus, 1);
        let rest = reminder::notification_body(Phase::ShortBreak, 1);
        assert_ne!(focus, rest);
        assert_eq!(rest, reminder::notification_body(Phase::LongBreak, 1));
        assert_eq!(reminder::notification_title(), APP_NAME);
        assert!(APP_ID.starts_with("LittleTomato."));
    }
    #[test]
    fn a_follow_up_reads_differently_without_growing_louder() {
        for (phase, first, again) in [
            (
                Phase::Focus,
                reminder::notification_body(Phase::Focus, 1),
                reminder::notification_body(Phase::Focus, 2),
            ),
            (
                Phase::ShortBreak,
                reminder::notification_body(Phase::ShortBreak, 1),
                reminder::notification_body(Phase::ShortBreak, 2),
            ),
        ] {
            assert_ne!(first, again, "{phase:?} must not repeat itself");
            assert!(again.chars().count() <= 40);
            assert!(!again.contains('!'));
            assert_eq!(again, reminder::notification_body(phase, 3));
        }
    }
}
