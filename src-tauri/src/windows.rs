use crate::database;

#[cfg(target_os = "windows")]
#[link(name = "user32")]
unsafe extern "system" {
    fn GetAsyncKeyState(key: i32) -> i16;
}

fn pointer_pressed() -> bool {
    #[cfg(target_os = "windows")]
    // Query only; keep the existing hit target during a mouse press or native drag.
    unsafe {
        GetAsyncKeyState(1) < 0 || GetAsyncKeyState(2) < 0
    }
    #[cfg(not(target_os = "windows"))]
    {
        false
    }
}
use serde::{Deserialize, Serialize};
use std::{
    path::Path,
    sync::Mutex,
    time::{Duration, Instant},
};
use tauri::{Emitter, Manager, PhysicalPosition, WebviewWindow, WindowEvent};

#[derive(Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
struct PointerPose {
    x: f64,
    y: f64,
    window_x: f64,
    window_y: f64,
    pressed: bool,
}

#[derive(Clone, Deserialize)]
pub struct HitArea {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    radius: f64,
}
impl HitArea {
    fn contains(&self, x: f64, y: f64) -> bool {
        let x = x - self.x;
        let y = y - self.y;
        if x < 0.0 || y < 0.0 || x > self.width || y > self.height {
            return false;
        }
        let r = self
            .radius
            .min(self.width / 2.0)
            .min(self.height / 2.0)
            .max(0.0);
        let dx = x - x.clamp(r, self.width - r);
        let dy = y - y.clamp(r, self.height - r);
        dx * dx + dy * dy <= r * r
    }
}
#[derive(Default)]
pub struct Interaction {
    pub areas: Mutex<Vec<HitArea>>,
}
#[tauri::command]
pub fn set_hit_areas(
    state: tauri::State<'_, Interaction>,
    areas: Vec<HitArea>,
) -> Result<(), String> {
    if areas.len() > 32
        || areas.iter().any(|a| {
            ![a.x, a.y, a.width, a.height, a.radius]
                .iter()
                .all(|n| n.is_finite())
                || a.width < 0.0
                || a.height < 0.0
        })
    {
        return Err("Invalid hit areas".into());
    }
    *state.areas.lock().map_err(|e| e.to_string())? = areas;
    Ok(())
}
/// A monitor work area, in physical pixels.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Area {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}
impl Area {
    fn right(self) -> i32 {
        self.x.saturating_add(self.width)
    }
    fn bottom(self) -> i32 {
        self.y.saturating_add(self.height)
    }
    fn center(self) -> (i64, i64) {
        (
            self.x as i64 + self.width as i64 / 2,
            self.y as i64 + self.height as i64 / 2,
        )
    }
}

/// Enough of the pet on one screen to grab it again.
const KEEP: i32 = 24;

/// Does this screen give the pet a usable grab strip?
fn has_grab_strip(pet: Area, area: Area) -> bool {
    let width = pet.right().min(area.right()) - pet.x.max(area.x);
    let height = pet.bottom().min(area.bottom()) - pet.y.max(area.y);
    width >= KEEP && height >= KEEP
}

/// How much of the pet lies on one screen, in square pixels.
fn covered(pet: Area, area: Area) -> i64 {
    let width = (pet.right().min(area.right()) - pet.x.max(area.x)).max(0) as i64;
    let height = (pet.bottom().min(area.bottom()) - pet.y.max(area.y)).max(0) as i64;
    width * height
}

/// Keep the pet reachable without pinning it to one screen.
///
/// Work areas are not one big rectangle: two screens can be offset so that a
/// real hole sits between them. Clamping to the bounding box of all screens
/// would happily park the pet inside that hole, where it is invisible and can
/// never be grabbed. Each screen is therefore tested on its own — the pet stays
/// exactly where it was dropped as long as a grab strip still lands on some
/// screen, and otherwise it is pulled onto the screen it overlaps most, or onto
/// the nearest one when it overlaps none.
pub fn keep_reachable(position: (i32, i32), size: (i32, i32), areas: &[Area]) -> (i32, i32) {
    if areas.is_empty() {
        return position;
    }
    let pet = Area {
        x: position.0,
        y: position.1,
        width: size.0,
        height: size.1,
    };
    if areas.iter().any(|area| has_grab_strip(pet, *area)) {
        return position;
    }
    let overlap = areas
        .iter()
        .copied()
        .max_by_key(|area| covered(pet, *area))
        .unwrap_or(areas[0]);
    let target = if covered(pet, overlap) > 0 {
        overlap
    } else {
        // Sitting in a hole between screens: fall back to the nearest one.
        let (cx, cy) = pet.center();
        *areas
            .iter()
            .min_by_key(|area| {
                let (ax, ay) = area.center();
                (ax - cx).pow(2) + (ay - cy).pow(2)
            })
            .unwrap_or(&areas[0])
    };
    // A screen smaller than the pet cannot satisfy both edges at once.
    let clamp = |value: i32, start: i32, end: i32, span: i32, offset: i32| {
        let min = start - span + KEEP;
        let max = end - KEEP;
        if min <= max {
            value.clamp(min, max)
        } else {
            offset
        }
    };
    (
        clamp(
            position.0,
            target.x,
            target.right(),
            pet.width,
            target.x + (target.width - pet.width) / 2,
        ),
        clamp(
            position.1,
            target.y,
            target.bottom(),
            pet.height,
            target.y + (target.height - pet.height) / 2,
        ),
    )
}

pub fn place(window: &WebviewWindow, saved: Option<(i32, i32)>) -> tauri::Result<()> {
    let monitors = window.available_monitors()?;
    let size = window.outer_size()?;
    if monitors.is_empty() {
        return Ok(());
    }
    let areas: Vec<Area> = monitors
        .iter()
        .map(|monitor| {
            let area = monitor.work_area();
            Area {
                x: area.position.x,
                y: area.position.y,
                width: area.size.width as i32,
                height: area.size.height as i32,
            }
        })
        .collect();
    let pet = (size.width as i32, size.height as i32);
    // The pet stays wherever it is dropped, edges included: there is no margin
    // and no edge snapping, only the reachability guard above.
    let position = match saved {
        Some(position) => position,
        None => {
            let primary = window.primary_monitor()?;
            let fallback = areas.first().copied();
            let area = match primary.as_ref().map(|monitor| monitor.work_area()) {
                Some(area) => Area {
                    x: area.position.x,
                    y: area.position.y,
                    width: area.size.width as i32,
                    height: area.size.height as i32,
                },
                None => match fallback {
                    Some(area) => area,
                    None => return Ok(()),
                },
            };
            let margin = (12.0 * window.scale_factor().unwrap_or(1.0)) as i32;
            (
                area.right() - pet.0 - margin,
                area.bottom() - pet.1 - margin,
            )
        }
    };
    let (x, y) = keep_reachable(position, pet, &areas);
    window.set_position(PhysicalPosition::new(x, y))?;
    Ok(())
}

/// Bring the pet forward by asking the shell to start it again.
///
/// A background process cannot simply take the foreground: `SetForegroundWindow`
/// from here is refused by the Windows foreground lock, and `show()` on an
/// already visible window is a no-op. Starting our own executable through the
/// shell hands the request to `explorer.exe`, which is allowed to activate; the
/// relaunched copy exits at once and the single-instance plugin forwards the
/// request to this process, where `show()` runs with that permission.
///
/// `explorer.exe` is used by absolute path because the launcher may have
/// injected a `PATH` without `C:\Windows`, and it must run without a console —
/// it only forwards the request when it owns no console window.
pub fn reveal(app: &tauri::AppHandle) {
    if spawn_self().is_err() {
        // Falling back keeps the reminder visible even when the shell refuses.
        show(app);
    }
}

#[cfg(windows)]
fn spawn_self() -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    /// Detach from any console, without CREATE_NO_WINDOW (the two together
    /// stop explorer from starting at all).
    const DETACHED_PROCESS: u32 = 0x0000_0008;
    let executable = std::env::current_exe().map_err(|e| e.to_string())?;
    let root = std::env::var_os("SystemRoot").unwrap_or_else(|| "C:\\Windows".into());
    std::process::Command::new(std::path::Path::new(&root).join("explorer.exe"))
        .arg(executable)
        .creation_flags(DETACHED_PROCESS)
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}
#[cfg(not(windows))]
fn spawn_self() -> Result<(), String> {
    Err("仅支持 Windows".into())
}
pub fn setup(window: WebviewWindow, path: &Path) -> Result<(), String> {
    let saved = database::setting(path, "window_position")?
        .and_then(|json| serde_json::from_str(&json).ok());
    place(&window, saved).map_err(|e| e.to_string())?;
    let close_window = window.clone();
    window.on_window_event(move |event| {
        if let WindowEvent::CloseRequested { api, .. } = event {
            api.prevent_close();
            let _ = close_window.hide();
        }
    });
    let path = path.to_owned();
    std::thread::spawn(move || {
        let mut ignored = false;
        let mut last_position = window.outer_position().ok();
        let mut moved_at = Instant::now();
        let mut dirty = false;
        let mut checked = Instant::now();
        let mut last_pose = None;
        loop {
            std::thread::sleep(Duration::from_millis(32));
            let Ok(position) = window.outer_position() else {
                break;
            };
            if last_position != Some(position) {
                last_position = Some(position);
                moved_at = Instant::now();
                dirty = true;
            }
            if dirty && moved_at.elapsed() > Duration::from_millis(500) && !pointer_pressed() {
                if let Err(e) = place(&window, Some((position.x, position.y))) {
                    eprintln!("Window placement: {e}");
                }
                if let Ok(p) = window.outer_position() {
                    if let Err(e) = database::set_setting(
                        &path,
                        "window_position",
                        &format!("[{},{}]", p.x, p.y),
                    ) {
                        eprintln!("Save placement: {e}");
                    }
                    last_position = Some(p);
                }
                dirty = false;
            }
            if checked.elapsed() > Duration::from_secs(3) && !dirty && !pointer_pressed() {
                let _ = place(&window, Some((position.x, position.y)));
                checked = Instant::now();
            }
            if !window.is_visible().unwrap_or(false) {
                last_pose = None;
                continue;
            }
            if let (Ok(cursor), Ok(scale)) = (window.cursor_position(), window.scale_factor()) {
                let pose = PointerPose {
                    x: (cursor.x - position.x as f64) / scale,
                    y: (cursor.y - position.y as f64) / scale,
                    window_x: position.x as f64 / scale,
                    window_y: position.y as f64 / scale,
                    pressed: pointer_pressed(),
                };
                if last_pose.as_ref() != Some(&pose) {
                    let _ = window.emit("pet-pointer", &pose);
                    last_pose = Some(pose);
                }
                let state = window.state::<Interaction>();
                let Ok(areas) = state.areas.lock() else {
                    continue;
                };
                let hit = areas.is_empty()
                    || areas.iter().any(|a| {
                        a.contains(
                            (cursor.x - position.x as f64) / scale,
                            (cursor.y - position.y as f64) / scale,
                        )
                    });
                // Tauri dispatches window calls to the UI thread. Never hold a
                // mutex that an IPC command on that thread may also need.
                drop(areas);
                if ignored == hit
                    && !pointer_pressed()
                    && window.set_ignore_cursor_events(!hit).is_ok()
                {
                    ignored = !hit;
                }
            }
        }
    });
    Ok(())
}
pub fn show(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let p = w.outer_position().ok().map(|p| (p.x, p.y));
        let _ = place(&w, p);
        let _ = w.show();
        let _ = w.set_focus();
    }
}
pub fn toggle(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        if w.is_visible().unwrap_or(false) {
            let _ = w.hide();
        } else {
            show(app);
        }
    }
}
/// Windows' own verdict on whether a full-screen application or presentation
/// mode owns the screen. Reminders are then held back instead of interrupting.
///
/// A failed query is reported as "not full screen": a reminder must never be
/// lost just because a system call was unavailable.
pub fn fullscreen_holds_reminders() -> bool {
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::Shell::SHQueryUserNotificationState;
        let mut state = 0;
        if unsafe { SHQueryUserNotificationState(&mut state) } < 0 {
            return false;
        }
        holds_reminders(state)
    }
    #[cfg(not(windows))]
    {
        false
    }
}
/// Kept separate from the native call so the policy itself stays testable.
#[cfg(windows)]
fn holds_reminders(state: i32) -> bool {
    use windows_sys::Win32::UI::Shell::{
        QUNS_BUSY, QUNS_PRESENTATION_MODE, QUNS_RUNNING_D3D_FULL_SCREEN,
    };
    matches!(
        state,
        QUNS_BUSY | QUNS_RUNNING_D3D_FULL_SCREEN | QUNS_PRESENTATION_MODE
    )
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn transparent_corners_are_not_interactive() {
        let a = HitArea {
            x: 10.0,
            y: 20.0,
            width: 100.0,
            height: 60.0,
            radius: 20.0,
        };
        assert!(!a.contains(10.0, 20.0));
        assert!(a.contains(60.0, 50.0));
        assert!(!a.contains(0.0, 50.0));
    }
    #[cfg(windows)]
    #[test]
    fn only_real_full_screen_states_hold_reminders() {
        use windows_sys::Win32::UI::Shell::{
            QUNS_ACCEPTS_NOTIFICATIONS, QUNS_APP, QUNS_BUSY, QUNS_NOT_PRESENT,
            QUNS_PRESENTATION_MODE, QUNS_QUIET_TIME, QUNS_RUNNING_D3D_FULL_SCREEN,
        };
        assert!(holds_reminders(QUNS_BUSY));
        assert!(holds_reminders(QUNS_RUNNING_D3D_FULL_SCREEN));
        assert!(holds_reminders(QUNS_PRESENTATION_MODE));
        // Quiet hours are a notification policy, not a full-screen state: the pet
        // still holds the reminder in its own window.
        assert!(!holds_reminders(QUNS_QUIET_TIME));
        assert!(!holds_reminders(QUNS_ACCEPTS_NOTIFICATIONS));
        assert!(!holds_reminders(QUNS_APP));
        assert!(!holds_reminders(QUNS_NOT_PRESENT));
        // An unknown state from a future Windows build must not swallow reminders.
        assert!(!holds_reminders(0));
        assert!(!holds_reminders(99));
    }
    #[test]
    fn a_pet_that_still_has_a_grab_strip_stays_put() {
        let areas = [
            Area {
                x: 0,
                y: 0,
                width: 1920,
                height: 1040,
            },
            Area {
                x: 1920,
                y: 0,
                width: 1920,
                height: 1040,
            },
        ];
        // Well inside one screen.
        assert_eq!(keep_reachable((600, 400), (300, 420), &areas), (600, 400));
        // Straddling the seam: each screen still holds a strip.
        assert_eq!(keep_reachable((1800, 400), (300, 420), &areas), (1800, 400));
        // Hanging off the right edge, still grabbable.
        assert_eq!(keep_reachable((3700, 400), (300, 420), &areas), (3700, 400));
    }
    #[test]
    fn a_lost_pet_is_pulled_back_to_keep_a_grab_strip() {
        let areas = [Area {
            x: 0,
            y: 0,
            width: 1920,
            height: 1040,
        }];
        let (x, y) = keep_reachable((5000, 5000), (300, 420), &areas);
        assert_eq!((x, y), (1920 - KEEP, 1040 - KEEP));
    }
    #[test]
    fn a_hole_between_staggered_screens_is_not_a_valid_home() {
        // The right screen starts lower, so the area above it is a real hole.
        let areas = [
            Area {
                x: 0,
                y: 0,
                width: 1920,
                height: 1080,
            },
            Area {
                x: 1920,
                y: 600,
                width: 1920,
                height: 1080,
            },
        ];
        let (x, y) = keep_reachable((2000, 100), (300, 420), &areas);
        let pet = Area {
            x,
            y,
            width: 300,
            height: 420,
        };
        assert!(
            areas.iter().any(|area| has_grab_strip(pet, *area)),
            "pet at {x},{y} must land on a screen, not in the hole"
        );
    }
    #[test]
    fn negative_coordinates_on_a_left_hand_screen_are_kept() {
        let areas = [
            Area {
                x: -1920,
                y: 0,
                width: 1920,
                height: 1080,
            },
            Area {
                x: 0,
                y: 0,
                width: 1920,
                height: 1080,
            },
        ];
        assert_eq!(
            keep_reachable((-2000, 100), (300, 420), &areas),
            (-2000, 100)
        );
        let (x, _) = keep_reachable((-5000, 100), (300, 420), &areas);
        assert_eq!(x, -1920 - 300 + KEEP);
    }
    #[test]
    fn a_screen_smaller_than_the_pet_does_not_panic() {
        let areas = [Area {
            x: 0,
            y: 0,
            width: 200,
            height: 200,
        }];
        let (x, y) = keep_reachable((5000, 5000), (300, 420), &areas);
        let pet = Area {
            x,
            y,
            width: 300,
            height: 420,
        };
        assert!(has_grab_strip(pet, areas[0]));
    }
    #[test]
    fn no_monitors_keeps_the_saved_position() {
        assert_eq!(keep_reachable((120, 340), (300, 420), &[]), (120, 340));
    }
}
