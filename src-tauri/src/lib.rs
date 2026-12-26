mod backup;
mod clock;
mod commands;
mod database;
mod file_dialog;
mod notification;
mod presence;
mod reminder;
mod settings;
mod state_store;
mod stats;
mod system_events;
mod timer;
mod tray;
mod windows;
use std::{fs, path::PathBuf, sync::Mutex, time::Duration};
use tauri::{Emitter, Manager};
pub struct AppState {
    database_path: PathBuf,
    timer: Mutex<timer::Timer>,
    reminders: Mutex<reminder::Reminders>,
    presence: Mutex<presence::Presence>,
    system: system_events::SystemState,
}

/// Decide the single delivery channel for a due reminder and hand it over.
///
/// Never holds the reminder lock while touching windows or the notification
/// platform: the UI thread may be waiting for that same lock in a command.
fn deliver_reminder(app: &tauri::AppHandle) -> Result<(), String> {
    let state = app.state::<AppState>();
    let at_ms = reminder::now_ms();
    // The reminder policy is read fresh: a changed quiet window or style takes
    // effect on the next tick, without restarting the app.
    let policy = settings::load(&state.database_path).unwrap_or_default();
    // A locked or sleeping session holds reminders just like a full-screen app:
    // the user cannot see them, and being told on unlock is better than a toast
    // nobody was there to read. Quiet hours follow the same rule.
    let quiet = policy.quiet_hours_active(settings::local_minute_of_day());
    let held_back = windows::fullscreen_holds_reminders() || state.system.blocked() || quiet;
    let visible = app
        .get_webview_window("main")
        .is_some_and(|window| window.is_visible().unwrap_or(false));
    let plan = {
        let reminders = state.reminders.lock().map_err(|e| e.to_string())?;
        let Some(current) = reminders.current.as_ref() else {
            return Ok(());
        };
        if !reminders.needs_delivery(at_ms) {
            return Ok(());
        }
        let channel = match reminder::choose_channel(
            held_back,
            visible,
            // Only reached when the reminder is still undelivered, so this is
            // exactly "the notification was already attempted".
            !reminders.needs_notification(at_ms),
        ) {
            Some(channel) => channel,
            None => return Ok(()),
        };
        if channel == reminder::Delivery::Cached && current.delivery == reminder::Delivery::Cached {
            return Ok(());
        }
        (
            current.event_id.clone(),
            current.phase,
            channel,
            current.attempts,
            policy.reminder_style,
            policy.reminder_sound,
        )
    };
    let (event_id, phase, channel, attempt, style, sound) = plan;
    let notified = if channel == reminder::Delivery::Notification {
        match notification::send(app, phase, attempt, sound) {
            Ok(()) => true,
            Err(error) => {
                eprintln!("Little Tomato notification unavailable ({error}); holding the reminder");
                false
            }
        }
    } else {
        false
    };
    let view = {
        let mut reminders = state.reminders.lock().map_err(|e| e.to_string())?;
        reminders.record_delivery(
            &state.database_path,
            &event_id,
            channel,
            notified,
            at_ms,
            style,
        )?;
        reminders.view(at_ms)
    };
    if let Some(view) = view.as_ref() {
        let _ = app.emit("reminder-changed", view);
    }
    if channel != reminder::Delivery::Cached {
        let _ = app.emit("reminder-due", view);
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // A portable build has no installer to register its toast identity.
    notification::register_identity();
    // Keep the explicit development data directory when launched at login.
    let args: Vec<_> = std::env::args_os().collect();
    if let Some(index) = args.iter().position(|arg| arg == "--runtime-dir")
        && let Some(path) = args
            .get(index + 1)
            .filter(|path| std::path::Path::new(path).is_absolute())
    {
        unsafe {
            std::env::set_var("LITTLE_TOMATO_RUNTIME_DIR", path);
        }
    }
    if let Some(runtime) = std::env::var_os("LITTLE_TOMATO_RUNTIME_DIR") {
        let webview = PathBuf::from(runtime).join("WebView2");
        fs::create_dir_all(&webview).expect("WebView2 directory");
        // Before WebView2 or any application worker threads start.
        unsafe {
            std::env::set_var("WEBVIEW2_USER_DATA_FOLDER", webview);
        }
    }
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            windows::show(app)
        }))
        .setup(|app| {
            let runtime = match std::env::var_os("LITTLE_TOMATO_RUNTIME_DIR") {
                Some(p) => PathBuf::from(p),
                None => app.path().app_local_data_dir()?,
            };
            let database_path = runtime.join("data/little-tomato.sqlite3");
            database::initialize(&database_path)?;
            let timer = timer::Timer::load(&database_path)?;
            let reminders = reminder::Reminders::load(&database_path)?;
            app.manage(AppState {
                database_path: database_path.clone(),
                timer: Mutex::new(timer),
                reminders: Mutex::new(reminders),
                presence: Mutex::new(presence::Presence::default()),
                system: system_events::SystemState::default(),
            });
            app.manage(windows::Interaction::default());
            tray::setup(app)?;
            if let Some(window) = app.get_webview_window("main") {
                system_events::install(&window)?;
                windows::setup(window, &database_path)?;
            }
            settings::apply(app.handle(), &settings::load(&database_path)?)?;
            if let Some(panel) = app.get_webview_window("settings") {
                let hide = panel.clone();
                panel.on_window_event(move |event| {
                    if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                        api.prevent_close();
                        let _ = hide.hide();
                    }
                });
            }
            #[cfg(debug_assertions)]
            if std::env::var_os("LITTLE_TOMATO_OPEN_SETTINGS_FOR_TEST").is_some() {
                let handle = app.handle().clone();
                std::thread::spawn(move || {
                    std::thread::sleep(Duration::from_millis(800));
                    if let Some(panel) = handle.get_webview_window("settings") {
                        let _ = panel.show();
                        let _ = panel.unminimize();
                        let _ = panel.set_focus();
                    }
                });
            }
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                loop {
                    std::thread::sleep(Duration::from_secs(1));
                    let state = handle.state::<AppState>();
                    match commands::tick_and_observe(&state) {
                        Ok(snapshot) => {
                            let waiting = state
                                .reminders
                                .lock()
                                .map(|reminders| reminders.needs_delivery(reminder::now_ms()))
                                .unwrap_or(false);
                            if let Err(error) = tray::refresh(&handle, &snapshot, waiting) {
                                let _ = handle.emit("app-error", error.to_string());
                            }
                            // Presence may hide/show the pet (full screen) before
                            // the reminder decides whether the window can take it.
                            presence::tick(&handle, &state);
                            if let Err(error) = deliver_reminder(&handle) {
                                let _ = handle.emit("app-error", error);
                            }
                        }
                        Err(error) => {
                            let _ = handle.emit("app-error", error);
                        }
                    }
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::runtime_status,
            commands::timer_snapshot,
            commands::timer_action,
            commands::quit_app,
            commands::reminder_snapshot,
            commands::reminder_action,
            commands::presence_status,
            commands::timer_history,
            commands::list_backups,
            commands::export_backup,
            commands::inspect_external_backup,
            commands::restore_backup,
            commands::restore_external_backup,
            commands::state_get,
            commands::state_set,
            settings::get_settings,
            settings::save_settings,
            settings::open_settings,
            windows::set_hit_areas
        ])
        .run(tauri::generate_context!())
        .expect("error while running Little Tomato");
}
