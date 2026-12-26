use crate::{
    AppState, backup, database, file_dialog, presence, reminder, settings, state_store, stats,
    timer::Snapshot, timer::Status,
};
use serde::Serialize;
use tauri::{Emitter, Manager, State};
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeStatus {
    completed_sessions: i64,
    focused_seconds: i64,
}
#[tauri::command]
pub fn runtime_status(state: State<'_, AppState>) -> Result<RuntimeStatus, String> {
    if backup::is_restoring(&state.database_path) {
        return Err("正在恢复备份，请稍候。".into());
    }
    database::open(&state.database_path)?.query_row("SELECT COUNT(*), COALESCE(SUM(elapsed_seconds),0) FROM (SELECT elapsed_seconds FROM timer_sessions WHERE kind='focus' AND completed=1 UNION ALL SELECT elapsed_seconds FROM timer_history WHERE phase='focus' AND completed=1)", [], |r| Ok(RuntimeStatus{completed_sessions:r.get(0)?,focused_seconds:r.get(1)?})).map_err(|e| e.to_string())
}
/// Advance the timer and pick up any phase that finished meanwhile.
///
/// The reminder is derived from the completed `timer_history` row, so every
/// caller — the one-second worker, a front-end poll or a tray action — shares
/// one idempotent path and cannot announce the same completion twice.
pub fn tick_and_observe(state: &AppState) -> Result<Snapshot, String> {
    let snapshot = {
        let mut timer = state.timer.lock().map_err(|e| e.to_string())?;
        if state.system.blocked() {
            timer.interrupt(&state.database_path, "system")?;
        } else {
            timer.tick(&state.database_path)?;
        }
        timer.snapshot.clone()
    };
    state
        .reminders
        .lock()
        .map_err(|e| e.to_string())?
        .sync(&state.database_path)?;
    Ok(snapshot)
}
#[tauri::command]
pub fn timer_snapshot(state: State<'_, AppState>) -> Result<Snapshot, String> {
    tick_and_observe(&state)
}
#[tauri::command]
pub fn timer_action(app: tauri::AppHandle, action: String) -> Result<Snapshot, String> {
    apply_action(&app, &action)
}
pub fn apply_action(app: &tauri::AppHandle, action: &str) -> Result<Snapshot, String> {
    let state = app.state::<AppState>();
    if state.system.blocked() && matches!(action, "start" | "resume" | "next") {
        return Err("系统仍在锁定或休眠，返回桌面后再继续吧。".into());
    }
    let snapshot = state
        .timer
        .lock()
        .map_err(|e| e.to_string())?
        .action(&state.database_path, action)?;
    // Moving on from the finished phase also resolves its reminder.
    if snapshot.status != Status::Completed {
        let view = {
            let mut reminders = state.reminders.lock().map_err(|e| e.to_string())?;
            reminders.dismiss(&state.database_path)?;
            reminders.view(reminder::now_ms())
        };
        let _ = app.emit("reminder-changed", view);
    }
    Ok(snapshot)
}
#[tauri::command]
pub fn reminder_snapshot(state: State<'_, AppState>) -> Result<Option<reminder::View>, String> {
    let reminders = state.reminders.lock().map_err(|e| e.to_string())?;
    Ok(reminders.view(reminder::now_ms()))
}
/// The reminder the user still has to deal with, if any.
pub fn current_reminder(app: &tauri::AppHandle) -> Option<reminder::View> {
    app.state::<AppState>()
        .reminders
        .lock()
        .ok()?
        .view(reminder::now_ms())
}
#[tauri::command]
pub fn reminder_action(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    action: String,
    minutes: Option<i64>,
) -> Result<Option<reminder::View>, String> {
    let at_ms = reminder::now_ms();
    let view = {
        let mut reminders = state.reminders.lock().map_err(|e| e.to_string())?;
        match action.as_str() {
            "snooze" => {
                let minutes = minutes.ok_or("请选择延后时长。")?;
                reminders.snooze(&state.database_path, minutes, at_ms)?;
            }
            "dismiss" => reminders.dismiss(&state.database_path)?,
            other => return Err(format!("未知的提醒操作：{other}")),
        }
        reminders.view(at_ms)
    };
    let _ = app.emit("reminder-changed", view.clone());
    Ok(view)
}
#[tauri::command]
pub fn quit_app(app: tauri::AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    let mut timer = state.timer.lock().map_err(|e| e.to_string())?;
    if timer.snapshot.status == Status::Running {
        timer.action(&state.database_path, "pause")?;
    }
    drop(timer);
    app.exit(0);
    Ok(())
}

#[tauri::command]
pub fn list_backups(state: State<'_, AppState>) -> Vec<backup::BackupEntry> {
    backup::list(&state.database_path)
}

/// Completed focus/break records for the statistics view (local calendar days
/// are grouped in the front end).
#[tauri::command]
pub fn timer_history(
    state: State<'_, AppState>,
    days: Option<i64>,
) -> Result<Vec<stats::HistoryEntry>, String> {
    stats::history(&state.database_path, days.unwrap_or(30))
}

#[tauri::command]
pub fn presence_status(state: State<'_, AppState>) -> Result<presence::View, String> {
    Ok(state
        .presence
        .lock()
        .map_err(|e| e.to_string())?
        .view
        .clone())
}

/// 读取前端的成长状态或引导状态（key/value，值是 JSON 文本）。
#[tauri::command]
pub fn state_get(state: State<'_, AppState>, key: String) -> Result<Option<String>, String> {
    state_store::get(&state.database_path, &key)
}

/// 写入前端的成长状态或引导状态；恢复备份期间由底层写入保护处理。
#[tauri::command]
pub fn state_set(state: State<'_, AppState>, key: String, value: String) -> Result<(), String> {
    state_store::set(&state.database_path, &key, &value)
}

/// Ask for a destination with the native save dialog and write a portable copy.
/// `None` means the user cancelled.
#[tauri::command]
pub fn export_backup(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<Option<String>, String> {
    let Some(destination) = file_dialog::choose_export_path(&app)? else {
        return Ok(None);
    };
    let written = backup::export_file(&state.database_path, &destination)?;
    Ok(Some(written.to_string_lossy().into_owned()))
}

/// Pick and validate a portable backup. `None` means the user cancelled.
#[tauri::command]
pub fn inspect_external_backup(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<Option<backup::BackupEntry>, String> {
    let Some(source) = file_dialog::choose_import_path(&app)? else {
        return Ok(None);
    };
    backup::inspect_external_file(&state.database_path, &source).map(Some)
}

/// Restore a backup from the app's backup folder.
///
/// The timer and reminder locks are held across the swap so the background
/// worker cannot write while SQLite pages are being replaced. Afterwards the
/// in-memory state is reloaded from the restored database and the UI is told.
#[tauri::command]
pub fn restore_backup(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    file_name: String,
) -> Result<backup::RestoreOutcome, String> {
    restore_and_reload(&app, &state, |database_path| {
        backup::restore_file(database_path, &file_name)
    })
}

/// Restore a portable export selected outside the app's backup folder.
#[tauri::command]
pub fn restore_external_backup(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    path: String,
) -> Result<backup::RestoreOutcome, String> {
    restore_and_reload(&app, &state, |database_path| {
        backup::restore_external_file(database_path, std::path::Path::new(&path))
    })
}

fn restore_and_reload(
    app: &tauri::AppHandle,
    state: &State<'_, AppState>,
    restore: impl FnOnce(&std::path::Path) -> Result<backup::RestoreOutcome, String>,
) -> Result<backup::RestoreOutcome, String> {
    let mut timer = state.timer.lock().map_err(|e| e.to_string())?;
    let mut reminders = state.reminders.lock().map_err(|e| e.to_string())?;
    let outcome = restore(&state.database_path)?;
    let restored_timer = crate::timer::Timer::load(&state.database_path)?;
    let restored_reminders = reminder::Reminders::load(&state.database_path)?;
    *timer = restored_timer;
    *reminders = restored_reminders;
    let restored_settings = settings::load(&state.database_path)?;
    let view = reminders.view(reminder::now_ms());
    drop(reminders);
    drop(timer);
    let _ = settings::apply(app, &restored_settings);
    let _ = app.emit("settings-changed", &restored_settings);
    let _ = app.emit("timer-changed", ());
    let _ = app.emit("reminder-changed", view);
    Ok(outcome)
}
