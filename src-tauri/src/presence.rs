//! Desktop presence: input idleness and full-screen ownership turned into
//! gentle pet behaviour (nap while idle, hide while a full-screen app owns the
//! screen).
//!
//! Window calls are always made without holding the presence lock; the lock is
//! only held for the small state transition. This mirrors the reminder worker,
//! where the UI thread may be waiting for the same mutex.

use crate::{AppState, settings, windows};
use serde::Serialize;
use tauri::{Emitter, Manager};

pub const IDLE_NAP_SECONDS: u64 = 300;

#[derive(Clone, Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct View {
    pub idle_seconds: u64,
    pub fullscreen: bool,
    pub sleeping: bool,
    pub auto_hidden: bool,
}

#[derive(Default)]
pub struct Presence {
    pub view: View,
    hidden_for_fullscreen: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Action {
    None,
    Hide,
    Show,
}

/// Seconds since the last keyboard or mouse input.
#[cfg(windows)]
pub fn idle_seconds() -> u64 {
    use windows_sys::Win32::{
        System::SystemInformation::GetTickCount,
        UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO},
    };
    let mut info = LASTINPUTINFO {
        cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32,
        dwTime: 0,
    };
    if unsafe { GetLastInputInfo(&mut info) } == 0 {
        return 0;
    }
    let now = unsafe { GetTickCount() };
    (now.wrapping_sub(info.dwTime) / 1000) as u64
}

#[cfg(not(windows))]
pub fn idle_seconds() -> u64 {
    0
}

/// Pure state transition, kept separate from Tauri so it can be tested.
pub fn transition(
    state: &mut Presence,
    idle_seconds: u64,
    fullscreen: bool,
    visible: bool,
    sleeping: bool,
) -> Action {
    let action = if fullscreen {
        if !state.hidden_for_fullscreen && visible {
            state.hidden_for_fullscreen = true;
            Action::Hide
        } else {
            Action::None
        }
    } else if state.hidden_for_fullscreen {
        state.hidden_for_fullscreen = false;
        if visible { Action::None } else { Action::Show }
    } else {
        Action::None
    };
    state.view = View {
        idle_seconds,
        fullscreen,
        sleeping,
        auto_hidden: state.hidden_for_fullscreen,
    };
    action
}

pub fn should_sleep(idle_seconds: u64, idle_nap: bool, threshold: u64) -> bool {
    idle_nap && idle_seconds >= threshold
}

/// The nap threshold can be shortened for smoke tests; production keeps 5 min.
fn nap_threshold() -> u64 {
    std::env::var("LITTLE_TOMATO_IDLE_NAP_SECONDS")
        .ok()
        .and_then(|value| value.parse::<u64>().ok())
        .filter(|value| *value >= 1)
        .unwrap_or(IDLE_NAP_SECONDS)
}

/// Called once per worker tick. Performs at most one window hide/show and emits
/// `presence-changed` only when the visible state actually changes.
pub fn tick(app: &tauri::AppHandle, state: &AppState) {
    let policy = settings::load(&state.database_path).unwrap_or_default();
    let idle = idle_seconds();
    let fullscreen = windows::fullscreen_holds_reminders();
    let window = app.get_webview_window("main");
    let visible = window
        .as_ref()
        .is_some_and(|window| window.is_visible().unwrap_or(false));
    let (action, changed, view) = {
        let Ok(mut presence) = state.presence.lock() else {
            return;
        };
        let before = presence.view.clone();
        let sleeping = should_sleep(idle, policy.idle_nap, nap_threshold());
        let action = transition(&mut presence, idle, fullscreen, visible, sleeping);
        let changed = before.fullscreen != presence.view.fullscreen
            || before.sleeping != presence.view.sleeping
            || before.auto_hidden != presence.view.auto_hidden;
        (action, changed, presence.view.clone())
    };
    match action {
        Action::Hide => {
            if let Some(window) = window.as_ref() {
                let _ = window.hide();
            }
        }
        Action::Show => {
            // Do not steal focus when a full-screen app ends.
            if let Some(window) = window.as_ref() {
                let _ = window.show();
            }
        }
        Action::None => {}
    }
    if changed {
        eprintln!(
            "[presence] sleeping={} idle={}s fullscreen={} auto_hidden={}",
            view.sleeping, view.idle_seconds, view.fullscreen, view.auto_hidden
        );
        let _ = app.emit("presence-changed", view);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn entering_full_screen_hides_only_a_visible_pet() {
        let mut presence = Presence::default();
        assert_eq!(
            transition(&mut presence, 0, true, true, false),
            Action::Hide
        );
        assert!(presence.view.auto_hidden);
        assert_eq!(
            transition(&mut presence, 0, true, false, false),
            Action::None
        );

        // If the user had already hidden the pet, leaving full screen must not
        // bring it back.
        let mut hidden_by_user = Presence::default();
        assert_eq!(
            transition(&mut hidden_by_user, 0, true, false, false),
            Action::None
        );
        assert!(!hidden_by_user.view.auto_hidden);
        assert_eq!(
            transition(&mut hidden_by_user, 0, false, false, false),
            Action::None
        );
    }

    #[test]
    fn leaving_full_screen_restores_only_what_presence_hid() {
        let mut presence = Presence::default();
        transition(&mut presence, 0, true, true, false);
        assert_eq!(
            transition(&mut presence, 0, false, false, false),
            Action::Show
        );
        assert!(!presence.view.auto_hidden);
        assert!(!presence.view.fullscreen);
        assert_eq!(
            transition(&mut presence, 0, false, true, false),
            Action::None
        );

        // A pet the user re-showed during full screen stays visible.
        let mut presence = Presence::default();
        transition(&mut presence, 0, true, true, false);
        assert_eq!(
            transition(&mut presence, 0, false, true, false),
            Action::None
        );
        assert!(!presence.view.auto_hidden);
    }

    #[test]
    fn idle_nap_starts_at_the_threshold_and_can_be_disabled() {
        let mut presence = Presence::default();
        assert!(!should_sleep(IDLE_NAP_SECONDS - 1, true, IDLE_NAP_SECONDS));
        assert!(should_sleep(IDLE_NAP_SECONDS, true, IDLE_NAP_SECONDS));
        assert!(!should_sleep(IDLE_NAP_SECONDS, false, IDLE_NAP_SECONDS));
        assert!(!should_sleep(0, true, IDLE_NAP_SECONDS));
        transition(&mut presence, IDLE_NAP_SECONDS - 1, false, true, false);
        assert!(!presence.view.sleeping);
        transition(&mut presence, IDLE_NAP_SECONDS, false, true, true);
        assert!(presence.view.sleeping);
        transition(&mut presence, 0, false, true, false);
        assert!(!presence.view.sleeping);
        assert_eq!(presence.view.idle_seconds, 0);
    }
}
