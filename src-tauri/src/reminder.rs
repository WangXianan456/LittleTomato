//! Reminder service for finished phases.
//!
//! The completed `timer_history` row is the stable identity of a reminder: it is
//! inserted exactly once, inside the same transaction as the timer transition,
//! so repeated ticks, restarts and reconnected UIs cannot produce a second
//! notification for the same finished phase. At most one reminder is kept, and
//! snoozing only moves the reminder — never the recorded focus history.
use crate::{database, settings::ReminderStyle, timer::Phase};
use rusqlite::OptionalExtension;
use serde::{Deserialize, Serialize};
use std::path::Path;

/// The only snooze durations the first version offers.
pub const SNOOZE_MINUTES: [i64; 3] = [5, 10, 15];

/// Follow-ups for a reminder nobody acted on, in milliseconds, by style.
///
/// Every style stays finite: a finished phase must never turn into a nag that
/// keeps interrupting the rest of the afternoon, and even the strict style
/// remains skippable.
pub fn nag_delays(style: ReminderStyle) -> &'static [i64] {
    match style {
        ReminderStyle::Gentle => &[10 * 60_000],
        ReminderStyle::Standard => &[5 * 60_000, 15 * 60_000],
        ReminderStyle::Strict => &[3 * 60_000, 8 * 60_000, 15 * 60_000],
    }
}

pub fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as i64
}

fn phase_from_key(key: &str) -> Result<Phase, String> {
    match key {
        "focus" => Ok(Phase::Focus),
        "short_break" => Ok(Phase::ShortBreak),
        "long_break" => Ok(Phase::LongBreak),
        other => Err(format!("未知的计时阶段：{other}")),
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Status {
    Pending,
    Snoozed,
}

/// Where the reminder was last handed to the user.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Delivery {
    /// The pet window was visible and took the reminder itself.
    Visible,
    /// The pet was hidden, so a Windows notification was attempted.
    Notification,
    /// Full screen or an unhandled state: held back until it is safe to show.
    Cached,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Reminder {
    pub event_id: String,
    pub phase: Phase,
    pub completed_at_ms: i64,
    pub status: Status,
    #[serde(default)]
    pub snooze_until_ms: Option<i64>,
    pub delivery: Delivery,
    #[serde(default)]
    pub delivered: bool,
    #[serde(default)]
    pub notified: bool,
    /// Deliveries made so far: 1 = only the first one, 2+ = a follow-up nudge.
    #[serde(default)]
    pub attempts: u32,
    /// When the next follow-up is due; `None` once the budget is spent.
    #[serde(default)]
    pub next_nag_at_ms: Option<i64>,
}

impl Reminder {
    /// Book the next gentler nudge, if this reminder still has one.
    fn schedule_nag(&mut self, at_ms: i64, style: ReminderStyle) {
        self.attempts = self.attempts.saturating_add(1);
        self.notified = false;
        self.next_nag_at_ms = nag_delays(style)
            .get(self.attempts.saturating_sub(1) as usize)
            .and_then(|delay| at_ms.checked_add(*delay));
    }
}

/// What the front end is allowed to see.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct View {
    pub event_id: String,
    pub phase: Phase,
    pub completed_at_ms: i64,
    pub status: Status,
    pub snooze_until_ms: Option<i64>,
    pub minutes_remaining: Option<i64>,
    pub delivery: Delivery,
    /// 0 = never handed over yet, 1 = first delivery, 2+ = a follow-up nudge.
    pub attempts: u32,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Reminders {
    pub current: Option<Reminder>,
    last_history_id: i64,
}

impl Reminders {
    pub fn load(path: &Path) -> Result<Self, String> {
        let connection = database::open(path)?;
        let row = connection
            .query_row(
                "SELECT payload, last_history_id FROM reminder_state WHERE id=1",
                [],
                |r| Ok((r.get::<_, Option<String>>(0)?, r.get::<_, i64>(1)?)),
            )
            .optional()
            .map_err(|e| e.to_string())?;
        let Some((payload, watermark)) = row else {
            // A database that predates this table keeps its history as history.
            let newest: i64 = connection
                .query_row(
                    "SELECT COALESCE(MAX(id),0) FROM timer_history WHERE completed=1",
                    [],
                    |r| r.get(0),
                )
                .map_err(|e| e.to_string())?;
            let reminders = Self {
                current: None,
                last_history_id: newest,
            };
            reminders.persist(path)?;
            return Ok(reminders);
        };
        let current = match payload {
            Some(json) => match serde_json::from_str::<Reminder>(&json) {
                Ok(reminder) => Some(reminder),
                // A reminder is transient, unlike the timer: never block start-up.
                Err(error) => {
                    eprintln!("Discarding unreadable reminder: {error}");
                    None
                }
            },
            None => None,
        };
        Ok(Self {
            current,
            last_history_id: watermark,
        })
    }

    fn persist(&self, path: &Path) -> Result<(), String> {
        if let Err(error) = crate::backup::ensure_daily(path) {
            eprintln!("Daily backup skipped: {error}");
        }
        let payload = match &self.current {
            Some(reminder) => Some(serde_json::to_string(reminder).map_err(|e| e.to_string())?),
            None => None,
        };
        database::open(path)?
            .execute(
                "INSERT INTO reminder_state(id,payload,last_history_id) VALUES(1,?1,?2) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,last_history_id=excluded.last_history_id",
                rusqlite::params![payload, self.last_history_id],
            )
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    /// Promote the newest completed phase to a reminder. Idempotent: the history
    /// row is consumed once, and its watermark survives restarts.
    pub fn sync(&mut self, path: &Path) -> Result<bool, String> {
        let newest = database::open(path)?
            .query_row(
                "SELECT id, phase, ended_at FROM timer_history WHERE completed=1 ORDER BY id DESC LIMIT 1",
                [],
                |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, i64>(2)?)),
            )
            .optional()
            .map_err(|e| e.to_string())?;
        let Some((id, phase, ended_at)) = newest else {
            return Ok(false);
        };
        if id <= self.last_history_id {
            return Ok(false);
        }
        let next = Reminders {
            current: Some(Reminder {
                event_id: format!("history-{id}"),
                phase: phase_from_key(&phase)?,
                completed_at_ms: ended_at.saturating_mul(1000),
                status: Status::Pending,
                snooze_until_ms: None,
                delivery: Delivery::Cached,
                delivered: false,
                notified: false,
                attempts: 0,
                next_nag_at_ms: None,
            }),
            last_history_id: id,
        };
        next.persist(path)?;
        *self = next;
        Ok(true)
    }

    /// Is the reminder owed a hand-over right now?
    ///
    /// A pending reminder is owed its first delivery, then the booked follow-ups;
    /// a snoozed one is owed a delivery once the snooze runs out.
    pub fn is_due(&self, at_ms: i64) -> bool {
        self.current
            .as_ref()
            .is_some_and(|reminder| match reminder.status {
                Status::Snoozed => reminder.snooze_until_ms.is_none_or(|until| until <= at_ms),
                Status::Pending => {
                    !reminder.delivered || reminder.next_nag_at_ms.is_some_and(|at| at <= at_ms)
                }
            })
    }

    pub fn needs_delivery(&self, at_ms: i64) -> bool {
        self.is_due(at_ms)
    }

    pub fn needs_notification(&self, at_ms: i64) -> bool {
        self.is_due(at_ms)
            && self
                .current
                .as_ref()
                .is_some_and(|reminder| !reminder.notified)
    }

    /// Snooze the reminder itself; the completed history row is left untouched.
    pub fn snooze(&mut self, path: &Path, minutes: i64, at_ms: i64) -> Result<(), String> {
        if !SNOOZE_MINUTES.contains(&minutes) {
            return Err("延后时长只能是 5、10 或 15 分钟。".into());
        }
        let Some(reminder) = self.current.clone() else {
            return Err("现在没有需要延后的提醒。".into());
        };
        let mut next = reminder;
        next.status = Status::Snoozed;
        next.snooze_until_ms = Some(at_ms.saturating_add(minutes.saturating_mul(60_000)));
        next.delivered = false;
        // The snooze itself is the next hand-over. The follow-up budget is kept,
        // so repeated snoozing cannot turn into an endless stream of nudges.
        next.notified = false;
        next.next_nag_at_ms = None;
        let updated = Reminders {
            current: Some(next),
            last_history_id: self.last_history_id,
        };
        updated.persist(path)?;
        *self = updated;
        Ok(())
    }

    pub fn dismiss(&mut self, path: &Path) -> Result<(), String> {
        if self.current.is_none() {
            return Ok(());
        }
        let cleared = Reminders {
            current: None,
            last_history_id: self.last_history_id,
        };
        cleared.persist(path)?;
        *self = cleared;
        Ok(())
    }

    /// Record what happened on the delivery attempt. Only clears the snooze once
    /// the reminder actually reached the user.
    pub fn record_delivery(
        &mut self,
        path: &Path,
        event_id: &str,
        delivery: Delivery,
        notified: bool,
        at_ms: i64,
        style: ReminderStyle,
    ) -> Result<(), String> {
        let Some(reminder) = self.current.clone() else {
            return Ok(());
        };
        if reminder.event_id != event_id {
            return Ok(());
        }
        let mut next = reminder;
        next.delivery = delivery;
        match delivery {
            Delivery::Visible => {
                next.delivered = true;
                next.status = Status::Pending;
                next.snooze_until_ms = None;
                next.schedule_nag(at_ms, style);
            }
            Delivery::Notification => {
                next.notified = true;
                // A rejected notification is not a delivered reminder: the window
                // will take it the next time the pet is shown.
                next.delivered = notified;
                if notified {
                    next.status = Status::Pending;
                    next.snooze_until_ms = None;
                    next.schedule_nag(at_ms, style);
                }
            }
            Delivery::Cached => {}
        }
        let updated = Reminders {
            current: Some(next),
            last_history_id: self.last_history_id,
        };
        updated.persist(path)?;
        *self = updated;
        Ok(())
    }

    pub fn view(&self, at_ms: i64) -> Option<View> {
        let reminder = self.current.as_ref()?;
        let minutes_remaining = match (reminder.status, reminder.snooze_until_ms) {
            (Status::Snoozed, Some(until)) => Some(((until - at_ms).max(0) + 59_999) / 60_000),
            _ => None,
        };
        Some(View {
            event_id: reminder.event_id.clone(),
            phase: reminder.phase,
            completed_at_ms: reminder.completed_at_ms,
            status: reminder.status,
            snooze_until_ms: reminder.snooze_until_ms,
            minutes_remaining,
            delivery: reminder.delivery,
            attempts: reminder.attempts,
        })
    }
}

/// Which channel a due reminder should use right now.
///
/// `None` means "wait": the notification was already attempted and the pet is
/// still hidden, so the reminder is held for the window instead. A full-screen
/// app always wins, whatever the pet is doing.
pub fn choose_channel(
    fullscreen: bool,
    pet_visible: bool,
    notification_attempted: bool,
) -> Option<Delivery> {
    if fullscreen {
        Some(Delivery::Cached)
    } else if pet_visible {
        Some(Delivery::Visible)
    } else if notification_attempted {
        None
    } else {
        Some(Delivery::Notification)
    }
}

/// The copy used by the Windows notification.
///
/// The second and later attempts read as a softer "by the way" instead of
/// repeating the first sentence word for word.
pub fn notification_body(phase: Phase, attempt: u32) -> &'static str {
    match (phase, attempt >= 2) {
        (Phase::Focus, false) => "这一轮专注完成啦，起来动一动、看看远处吧。",
        (Phase::Focus, true) => "刚才那一轮已经完成啦，要不要先歇一会儿？",
        (Phase::ShortBreak | Phase::LongBreak, false) => "休息结束啦，准备好再开始下一轮。",
        (Phase::ShortBreak | Phase::LongBreak, true) => "已经歇了一会儿啦，准备好就继续吧。",
    }
}
pub fn notification_title() -> &'static str {
    "小番茄"
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_db() -> std::path::PathBuf {
        static NEXT_ID: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        let root = std::env::temp_dir().join(format!(
            "little-tomato-reminder-{}-{}-{}",
            std::process::id(),
            NEXT_ID.fetch_add(1, std::sync::atomic::Ordering::Relaxed),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let path = root.join("test.sqlite3");
        database::initialize(&path).unwrap();
        path
    }
    fn complete(path: &std::path::Path, phase: &str) {
        database::open(path)
            .unwrap()
            .execute(
                "INSERT INTO timer_history(phase,planned_seconds,elapsed_seconds,completed) VALUES(?1,1500,1500,1)",
                [phase],
            )
            .unwrap();
    }

    #[test]
    fn completion_becomes_one_stable_reminder() {
        let path = test_db();
        let mut reminders = Reminders::load(&path).unwrap();
        complete(&path, "focus");
        assert!(reminders.sync(&path).unwrap());
        let first = reminders.current.clone().unwrap();
        assert_eq!(first.phase, Phase::Focus);
        assert_eq!(first.status, Status::Pending);
        assert_eq!(first.event_id, "history-1");
        // Repeated ticks and restarts must not create a second reminder.
        assert!(!reminders.sync(&path).unwrap());
        let mut restarted = Reminders::load(&path).unwrap();
        assert!(!restarted.sync(&path).unwrap());
        assert_eq!(restarted.current.unwrap().event_id, first.event_id);
        std::fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn history_from_before_this_table_is_not_announced() {
        let path = test_db();
        complete(&path, "focus");
        // Simulate an upgrade that finds history but no reminder watermark yet.
        database::open(&path)
            .unwrap()
            .execute("DELETE FROM reminder_state", [])
            .unwrap();
        let mut reminders = Reminders::load(&path).unwrap();
        assert!(!reminders.sync(&path).unwrap());
        assert!(reminders.current.is_none());
        complete(&path, "short_break");
        assert!(reminders.sync(&path).unwrap());
        assert_eq!(reminders.current.unwrap().phase, Phase::ShortBreak);
        std::fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn only_the_newest_reminder_is_kept() {
        let path = test_db();
        let mut reminders = Reminders::load(&path).unwrap();
        complete(&path, "focus");
        assert!(reminders.sync(&path).unwrap());
        complete(&path, "short_break");
        assert!(reminders.sync(&path).unwrap());
        let current = reminders.current.clone().unwrap();
        assert_eq!(current.phase, Phase::ShortBreak);
        assert_eq!(current.event_id, "history-2");
        std::fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn snooze_accepts_only_offered_durations_and_accelerates() {
        let path = test_db();
        let mut reminders = Reminders::load(&path).unwrap();
        complete(&path, "focus");
        reminders.sync(&path).unwrap();
        let base = 1_000_000;
        assert!(reminders.snooze(&path, 7, base).is_err());
        reminders.snooze(&path, 5, base).unwrap();
        assert_eq!(
            reminders.current.as_ref().unwrap().delivery,
            Delivery::Cached
        );
        assert!(!reminders.is_due(base));
        assert!(!reminders.is_due(base + 5 * 60_000 - 1));
        assert!(reminders.is_due(base + 5 * 60_000));
        // No real waiting: the clock is injected everywhere.
        assert_eq!(reminders.view(base).unwrap().minutes_remaining, Some(5));
        assert_eq!(
            reminders
                .view(base + 4 * 60_000 + 1)
                .unwrap()
                .minutes_remaining,
            Some(1)
        );
        // Snoozing is a reminder action; the focus record is untouched.
        let recorded: i64 = database::open(&path)
            .unwrap()
            .query_row(
                "SELECT COUNT(*) FROM timer_history WHERE completed=1",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(recorded, 1);
        std::fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn snooze_survives_restart_until_it_expires() {
        let path = test_db();
        let mut reminders = Reminders::load(&path).unwrap();
        complete(&path, "long_break");
        reminders.sync(&path).unwrap();
        let base = 2_000_000;
        reminders.snooze(&path, 15, base).unwrap();
        let restarted = Reminders::load(&path).unwrap();
        assert!(!restarted.is_due(base + 60_000));
        assert!(restarted.is_due(base + 15 * 60_000));
        assert_eq!(restarted.view(base).unwrap().status, Status::Snoozed);
        std::fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn delivery_is_attempted_once_per_event() {
        let path = test_db();
        let mut reminders = Reminders::load(&path).unwrap();
        complete(&path, "focus");
        reminders.sync(&path).unwrap();
        let at = 3_000_000;
        assert!(reminders.needs_delivery(at));
        assert!(reminders.needs_notification(at));
        let event = reminders.current.clone().unwrap().event_id;
        reminders
            .record_delivery(
                &path,
                &event,
                Delivery::Visible,
                false,
                at,
                ReminderStyle::Standard,
            )
            .unwrap();
        assert!(!reminders.needs_delivery(at));
        assert!(!reminders.needs_notification(at));
        // A stale callback for an older event must not clear the current one.
        reminders
            .record_delivery(
                &path,
                "history-999",
                Delivery::Visible,
                false,
                at,
                ReminderStyle::Standard,
            )
            .unwrap();
        assert!(reminders.current.is_some());
        std::fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn an_ignored_reminder_gets_two_gentler_nudges_then_stops() {
        let path = test_db();
        let mut reminders = Reminders::load(&path).unwrap();
        complete(&path, "focus");
        reminders.sync(&path).unwrap();
        let first = 10_000_000;
        let event = reminders.current.clone().unwrap().event_id;

        reminders
            .record_delivery(
                &path,
                &event,
                Delivery::Visible,
                false,
                first,
                ReminderStyle::Standard,
            )
            .unwrap();
        let booked = reminders.current.clone().unwrap();
        assert_eq!(booked.attempts, 1);
        assert_eq!(
            booked.next_nag_at_ms,
            Some(first + nag_delays(ReminderStyle::Standard)[0])
        );
        assert!(!reminders.is_due(first + 60_000));

        // First follow-up five minutes later.
        let second = first + nag_delays(ReminderStyle::Standard)[0];
        assert!(reminders.needs_delivery(second));
        reminders
            .record_delivery(
                &path,
                &event,
                Delivery::Visible,
                false,
                second,
                ReminderStyle::Standard,
            )
            .unwrap();
        assert_eq!(reminders.current.as_ref().unwrap().attempts, 2);
        let third = second + nag_delays(ReminderStyle::Standard)[1];

        // Second follow-up, then silence for good.
        assert!(!reminders.is_due(third - 1));
        assert!(reminders.is_due(third));
        reminders
            .record_delivery(
                &path,
                &event,
                Delivery::Visible,
                false,
                third,
                ReminderStyle::Standard,
            )
            .unwrap();
        let spent = reminders.current.clone().unwrap();
        assert_eq!(spent.attempts, 3);
        assert_eq!(spent.next_nag_at_ms, None);
        assert!(!reminders.is_due(third + 86_400_000));
        assert!(!reminders.needs_delivery(third + 86_400_000));
        // The reminder itself is still there for the user to handle.
        assert!(reminders.view(third).is_some());
        std::fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn each_style_has_its_own_finite_follow_up_budget() {
        for (style, expected) in [
            (ReminderStyle::Gentle, vec![10 * 60_000]),
            (ReminderStyle::Standard, vec![5 * 60_000, 15 * 60_000]),
            (
                ReminderStyle::Strict,
                vec![3 * 60_000, 8 * 60_000, 15 * 60_000],
            ),
        ] {
            let path = test_db();
            let mut reminders = Reminders::load(&path).unwrap();
            complete(&path, "focus");
            reminders.sync(&path).unwrap();
            let event = reminders.current.clone().unwrap().event_id;
            let mut at = 30_000_000;
            reminders
                .record_delivery(&path, &event, Delivery::Visible, false, at, style)
                .unwrap();
            for delay in &expected {
                let booked = reminders.current.clone().unwrap().next_nag_at_ms;
                assert_eq!(booked, Some(at + delay));
                at += delay;
                assert!(reminders.needs_delivery(at));
                reminders
                    .record_delivery(&path, &event, Delivery::Visible, false, at, style)
                    .unwrap();
            }
            let spent = reminders.current.clone().unwrap();
            assert_eq!(spent.next_nag_at_ms, None);
            assert_eq!(spent.attempts, expected.len() as u32 + 1);
            assert!(!reminders.is_due(at + 86_400_000));
            std::fs::remove_dir_all(path.parent().unwrap()).unwrap();
        }
    }

    #[test]
    fn snoozing_cancels_the_booked_nudge_without_refilling_the_budget() {
        let path = test_db();
        let mut reminders = Reminders::load(&path).unwrap();
        complete(&path, "focus");
        reminders.sync(&path).unwrap();
        let at = 20_000_000;
        let event = reminders.current.clone().unwrap().event_id;
        reminders
            .record_delivery(
                &path,
                &event,
                Delivery::Visible,
                false,
                at,
                ReminderStyle::Standard,
            )
            .unwrap();
        reminders.snooze(&path, 5, at).unwrap();
        let snoozed = reminders.current.clone().unwrap();
        assert_eq!(snoozed.next_nag_at_ms, None);
        assert_eq!(snoozed.attempts, 1);
        assert!(!reminders.is_due(at + 4 * 60_000));
        assert!(reminders.is_due(at + 5 * 60_000));
        std::fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn a_failed_notification_waits_for_the_window() {
        let path = test_db();
        let mut reminders = Reminders::load(&path).unwrap();
        complete(&path, "focus");
        reminders.sync(&path).unwrap();
        let at = 4_000_000;
        let event = reminders.current.clone().unwrap().event_id;
        reminders
            .record_delivery(
                &path,
                &event,
                Delivery::Notification,
                false,
                at,
                ReminderStyle::Standard,
            )
            .unwrap();
        assert!(!reminders.needs_notification(at));
        // Still undelivered, so the visible path will pick it up later.
        assert!(reminders.needs_delivery(at));
        let restarted = Reminders::load(&path).unwrap();
        assert!(restarted.needs_delivery(at));
        assert!(!restarted.needs_notification(at));
        std::fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn cached_reminders_wait_for_full_screen_to_end() {
        let path = test_db();
        let mut reminders = Reminders::load(&path).unwrap();
        complete(&path, "focus");
        reminders.sync(&path).unwrap();
        let at = 5_000_000;
        let event = reminders.current.clone().unwrap().event_id;
        reminders
            .record_delivery(
                &path,
                &event,
                Delivery::Cached,
                false,
                at,
                ReminderStyle::Standard,
            )
            .unwrap();
        assert!(reminders.needs_delivery(at));
        assert!(reminders.needs_notification(at));
        assert_eq!(reminders.view(at).unwrap().delivery, Delivery::Cached);
        std::fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn dismiss_and_unknown_actions_are_safe() {
        let path = test_db();
        let mut reminders = Reminders::load(&path).unwrap();
        assert!(reminders.snooze(&path, 5, 0).is_err());
        reminders.dismiss(&path).unwrap();
        complete(&path, "focus");
        reminders.sync(&path).unwrap();
        reminders.dismiss(&path).unwrap();
        assert!(reminders.view(0).is_none());
        assert!(!reminders.is_due(0));
        let restarted = Reminders::load(&path).unwrap();
        assert!(restarted.current.is_none());
        std::fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn unreadable_payload_never_blocks_startup() {
        let path = test_db();
        database::open(&path)
            .unwrap()
            .execute(
                "UPDATE reminder_state SET payload='{not json' WHERE id=1",
                [],
            )
            .unwrap();
        let reminders = Reminders::load(&path).unwrap();
        assert!(reminders.current.is_none());
        std::fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn each_desktop_state_picks_one_channel() {
        // Visible pet takes the reminder itself, full screen wins over everything.
        assert_eq!(choose_channel(false, true, false), Some(Delivery::Visible));
        assert_eq!(
            choose_channel(false, false, false),
            Some(Delivery::Notification)
        );
        assert_eq!(choose_channel(true, true, false), Some(Delivery::Cached));
        assert_eq!(choose_channel(true, false, false), Some(Delivery::Cached));
        // Once the notification was attempted, the hidden window path waits.
        assert_eq!(choose_channel(false, false, true), None);
        assert_eq!(choose_channel(true, false, true), Some(Delivery::Cached));
        assert_eq!(choose_channel(false, true, true), Some(Delivery::Visible));
    }

    #[test]
    fn copy_stays_gentle_and_short() {
        for phase in [Phase::Focus, Phase::ShortBreak, Phase::LongBreak] {
            let body = notification_body(phase, 1);
            assert!(!body.is_empty());
            assert!(body.chars().count() <= 40);
            assert!(!body.contains('!'));
        }
    }
}
