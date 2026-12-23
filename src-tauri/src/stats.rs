//! Read completed timer records for the statistics view.
//!
//! The database stores absolute unix timestamps; the front end groups them by
//! the user's local calendar day so time zones and DST stay a display concern.

use crate::database;
use rusqlite::params;
use serde::Serialize;
use std::path::Path;

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryEntry {
    /// `focus`, `short_break`, `long_break`, or legacy `break`.
    pub kind: String,
    pub elapsed_seconds: i64,
    pub ended_at: i64,
}

/// Completed focus and break records from the last `days` days, oldest first.
pub fn history(path: &Path, days: i64) -> Result<Vec<HistoryEntry>, String> {
    let days = days.clamp(1, 366);
    let connection = database::open(path)?;
    let mut statement = connection
        .prepare(
            "SELECT kind, elapsed_seconds, ended_at FROM (
                SELECT 'focus' AS kind, elapsed_seconds, ended_at
                FROM timer_history WHERE phase='focus' AND completed=1
                UNION ALL
                SELECT phase AS kind, elapsed_seconds, ended_at
                FROM timer_history WHERE phase IN ('short_break','long_break') AND completed=1
                UNION ALL
                SELECT CASE WHEN kind='focus' THEN 'focus' ELSE 'break' END AS kind,
                       elapsed_seconds, ended_at
                FROM timer_sessions WHERE completed=1
            ) WHERE ended_at >= unixepoch() - ?1 * 86400
            ORDER BY ended_at ASC",
        )
        .map_err(|e| e.to_string())?;
    let rows = statement
        .query_map(params![days], |row| {
            Ok(HistoryEntry {
                kind: row.get(0)?,
                elapsed_seconds: row.get(1)?,
                ended_at: row.get(2)?,
            })
        })
        .map_err(|e| e.to_string())?;
    let entries = rows
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok(entries)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::database;

    fn test_db() -> std::path::PathBuf {
        static NEXT_ID: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        let root = std::env::temp_dir().join(format!(
            "little-tomato-stats-{}-{}-{}",
            std::process::id(),
            NEXT_ID.fetch_add(1, std::sync::atomic::Ordering::Relaxed),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let path = root.join("data/little-tomato.sqlite3");
        database::initialize(&path).unwrap();
        path
    }

    fn now() -> i64 {
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_secs() as i64
    }

    #[test]
    fn history_combines_both_tables_and_skips_old_or_incomplete() {
        let path = test_db();
        let current = now();
        let connection = database::open(&path).unwrap();
        let insert_history = |phase: &str, elapsed: i64, completed: i64, ended_at: i64| {
            connection
                .execute(
                    "INSERT INTO timer_history(phase,planned_seconds,elapsed_seconds,completed,ended_at) VALUES(?1,1500,?2,?3,?4)",
                    rusqlite::params![phase, elapsed, completed, ended_at],
                )
                .unwrap();
        };
        insert_history("focus", 1500, 1, current - 60);
        insert_history("short_break", 300, 1, current - 120);
        insert_history("long_break", 900, 1, current - 180);
        insert_history("focus", 1500, 0, current - 240);
        insert_history("focus", 1500, 1, current - 40 * 86400);
        connection
            .execute(
                "INSERT INTO timer_sessions(kind,planned_seconds,elapsed_seconds,completed,started_at,ended_at) VALUES('focus',1500,1200,1,?1,?2)",
                rusqlite::params![current - 400, current - 300],
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO timer_sessions(kind,planned_seconds,elapsed_seconds,completed,started_at,ended_at) VALUES('break',300,300,1,?1,?2)",
                rusqlite::params![current - 600, current - 500],
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO timer_sessions(kind,planned_seconds,elapsed_seconds,completed,started_at,ended_at) VALUES('focus',1500,1500,0,?1,?2)",
                rusqlite::params![current - 700, current - 650],
            )
            .unwrap();
        drop(connection);

        let entries = history(&path, 30).unwrap();
        assert_eq!(entries.len(), 5);
        let kinds: Vec<&str> = entries.iter().map(|entry| entry.kind.as_str()).collect();
        assert_eq!(
            kinds,
            vec!["break", "focus", "long_break", "short_break", "focus"]
        );
        assert_eq!(entries[0].elapsed_seconds, 300);
        assert_eq!(
            entries.iter().map(|e| e.elapsed_seconds).sum::<i64>(),
            300 + 1200 + 900 + 300 + 1500
        );
        assert!(
            entries
                .windows(2)
                .all(|pair| pair[0].ended_at <= pair[1].ended_at)
        );
        std::fs::remove_dir_all(path.parent().unwrap().parent().unwrap()).unwrap();
    }

    #[test]
    fn the_day_window_is_clamped_and_includes_the_whole_day() {
        let path = test_db();
        let current = now();
        let connection = database::open(&path).unwrap();
        connection
            .execute(
                "INSERT INTO timer_history(phase,planned_seconds,elapsed_seconds,completed,ended_at) VALUES('focus',1500,1500,1,?1)",
                rusqlite::params![current],
            )
            .unwrap();
        drop(connection);
        assert_eq!(history(&path, 0).unwrap().len(), 1);
        assert_eq!(history(&path, 1).unwrap().len(), 1);
        assert_eq!(history(&path, 9999).unwrap().len(), 1);
        std::fs::remove_dir_all(path.parent().unwrap().parent().unwrap()).unwrap();
    }
}
