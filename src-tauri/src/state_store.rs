use crate::database;
use std::path::Path;

/// 前端成长状态与引导状态共用的键前缀白名单。
///
/// 这些键是前端自由读写的状态，不是应用设置：只允许这三个前缀，避免
/// `state_set` 成为改写 `app_settings` 等内部记录的旁路。
const KEY_PREFIXES: [&str; 3] = ["growth.", "onboarding.", "ui."];
const MAX_KEY_BYTES: usize = 64;
const MAX_VALUE_BYTES: usize = 256 * 1024;

/// 键名必须是白名单前缀 + ASCII 字母数字与 `._-`，长度 1..=64。
/// 前缀均由 ASCII 组成，因此字节长度与字符长度一致。
fn validate_key(key: &str) -> Result<(), String> {
    let unsupported = || Err(format!("未支持的键：{key}"));
    if !(1..=MAX_KEY_BYTES).contains(&key.len()) {
        return unsupported();
    }
    let Some(rest) = KEY_PREFIXES
        .iter()
        .find_map(|prefix| key.strip_prefix(prefix))
    else {
        return unsupported();
    };
    if !rest
        .chars()
        .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '.' | '_' | '-'))
    {
        return unsupported();
    }
    Ok(())
}

/// 读取一个前端状态值；键不存在时返回 `None`。
pub fn get(path: &Path, key: &str) -> Result<Option<String>, String> {
    validate_key(key)?;
    database::setting(path, key)
}

/// 写入一个前端状态值。
///
/// 值必须是合法 JSON 且不超过 256 KiB：前端按 JSON 解析成长状态，存进库
/// 里的文本因此必须自洽。恢复备份期间的保护由 `database::set_setting`
/// 处理，这里不重复拦截。
pub fn set(path: &Path, key: &str, value: &str) -> Result<(), String> {
    validate_key(key)?;
    if value.len() > MAX_VALUE_BYTES {
        return Err("保存内容过大（上限 256 KiB）。".into());
    }
    serde_json::from_str::<serde_json::Value>(value)
        .map_err(|_| "保存内容必须是合法的 JSON。".to_string())?;
    database::set_setting(path, key, value)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::backup;
    use std::{
        fs, thread,
        time::{Duration, Instant},
    };

    fn test_db() -> std::path::PathBuf {
        static NEXT_ID: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        let root = std::env::temp_dir().join(format!(
            "little-tomato-state-{}-{}-{}",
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

    fn cleanup(path: &Path) {
        fs::remove_dir_all(path.parent().unwrap().parent().unwrap()).unwrap();
    }

    /// 等 `path` 进入“正在恢复”标记；超时返回 `false`，让用例给出清晰的失败。
    fn wait_until_restoring(path: &Path) -> bool {
        let deadline = Instant::now() + Duration::from_secs(5);
        while Instant::now() < deadline {
            if backup::is_restoring(path) {
                return true;
            }
            thread::sleep(Duration::from_millis(1));
        }
        false
    }

    fn spawn_restore(
        path: &Path,
        name: &str,
    ) -> thread::JoinHandle<Result<backup::RestoreOutcome, String>> {
        let path = path.to_path_buf();
        let name = name.to_string();
        thread::spawn(move || backup::restore_file(&path, &name))
    }

    /// 造一个“备份里是 `restored`、当前库里是 `current`”的数据库，返回备份名。
    fn prepared_restore(path: &Path, restored: &str, current: &str) -> String {
        set(path, "growth.today", restored).unwrap();
        let backup_path = backup::create(path, "manual", "restore marker").unwrap();
        let name = backup_path
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap()
            .to_string();
        set(path, "growth.today", current).unwrap();
        assert_eq!(get(path, "growth.today").unwrap().as_deref(), Some(current));
        name
    }

    #[test]
    fn set_is_silently_dropped_and_only_ok_while_the_database_is_restoring() {
        let path = test_db();
        let restored = r#"{"round":1,"note":"备份里的值"}"#;
        let current = r#"{"round":2,"note":"恢复前的值"}"#;
        let dropped = r#"{"round":3,"note":"恢复期间被丢弃的值"}"#;
        let name = prepared_restore(&path, restored, current);

        // 抓住数据库写锁，让换库停在“正在恢复”的窗口里，避免用例靠时序碰运气。
        let lock = database::open(&path).unwrap();
        lock.execute_batch("BEGIN IMMEDIATE").unwrap();
        let handle = spawn_restore(&path, &name);

        assert!(wait_until_restoring(&path), "5 秒内没有进入恢复状态");
        // 恢复期间写入应当是静默成功（丢弃是设计），库里仍是恢复前的值。
        set(&path, "growth.today", dropped).expect("恢复期间的写入应返回 Ok");
        set(&path, "growth.droppedDuringRestore", dropped).expect("新键同样应静默成功");
        assert_eq!(
            get(&path, "growth.today").unwrap().as_deref(),
            Some(current),
            "恢复期间 set 不应落库"
        );
        assert!(
            get(&path, "growth.droppedDuringRestore").unwrap().is_none(),
            "恢复期间 set 不应创建新键"
        );
        assert!(
            backup::is_restoring(&path),
            "恢复标记在断言期间提前消失，这次断言可能已经落到换库之后"
        );

        // 放开写锁，恢复继续并成功完成。
        lock.execute_batch("ROLLBACK").unwrap();
        drop(lock);
        handle.join().unwrap().unwrap();
        assert!(!backup::is_restoring(&path));
        // 备份里的值回来了，证明换库确实发生；期间那次写入从未落库。
        assert_eq!(
            get(&path, "growth.today").unwrap().as_deref(),
            Some(restored)
        );
        assert!(get(&path, "growth.droppedDuringRestore").unwrap().is_none());
        cleanup(&path);
    }

    #[test]
    fn writes_are_persisted_again_after_the_restore_has_ended() {
        let path = test_db();
        let restored = r#"{"round":1,"note":"备份里的值"}"#;
        let current = r#"{"round":2,"note":"恢复前的值"}"#;
        let name = prepared_restore(&path, restored, current);

        let outcome = backup::restore_file(&path, &name).unwrap();
        assert_eq!(outcome.restored_file, name);
        assert_eq!(outcome.schema_version, database::schema_version());
        assert!(!backup::is_restoring(&path), "恢复结束后标记应被清除");
        assert_eq!(
            get(&path, "growth.today").unwrap().as_deref(),
            Some(restored)
        );

        let after_restore = r#"{"round":4,"note":"恢复结束后写入"}"#;
        set(&path, "growth.today", after_restore).expect("恢复结束后写入应成功");
        assert_eq!(
            get(&path, "growth.today").unwrap().as_deref(),
            Some(after_restore)
        );
        cleanup(&path);
    }

    #[test]
    fn a_restore_of_one_database_does_not_drop_writes_to_another() {
        let restoring_path = test_db();
        let other_path = test_db();
        let restored = r#"{"round":1}"#;
        let current = r#"{"round":2}"#;
        let name = prepared_restore(&restoring_path, restored, current);
        let other_value = r#"{"round":"other-before"}"#;
        set(&other_path, "growth.today", other_value).unwrap();

        let lock = database::open(&restoring_path).unwrap();
        lock.execute_batch("BEGIN IMMEDIATE").unwrap();
        let handle = spawn_restore(&restoring_path, &name);
        assert!(
            wait_until_restoring(&restoring_path),
            "5 秒内没有进入恢复状态"
        );

        // 标记按路径记录：另一个库既不受恢复影响，也不会被误判为正在恢复。
        assert!(!backup::is_restoring(&other_path));
        let other_during = r#"{"round":"other-during"}"#;
        set(&other_path, "growth.today", other_during).expect("无关路径的写入不应被丢弃");
        set(&other_path, "growth.otherNewKey", other_during).expect("无关路径的新键应正常写入");
        assert_eq!(
            get(&other_path, "growth.today").unwrap().as_deref(),
            Some(other_during)
        );
        assert_eq!(
            get(&other_path, "growth.otherNewKey").unwrap().as_deref(),
            Some(other_during)
        );
        // 同一时刻，被恢复的那个库仍按设计丢弃写入，证明差别来自路径标记。
        set(&restoring_path, "growth.today", r#"{"round":3}"#).unwrap();
        assert_eq!(
            get(&restoring_path, "growth.today").unwrap().as_deref(),
            Some(current)
        );

        lock.execute_batch("ROLLBACK").unwrap();
        drop(lock);
        handle.join().unwrap().unwrap();
        assert!(!backup::is_restoring(&restoring_path));
        assert_eq!(
            get(&restoring_path, "growth.today").unwrap().as_deref(),
            Some(restored)
        );
        assert_eq!(
            get(&other_path, "growth.today").unwrap().as_deref(),
            Some(other_during)
        );
        cleanup(&restoring_path);
        cleanup(&other_path);
    }

    #[test]
    fn read_write_roundtrip_keeps_chinese_utf8() {
        let path = test_db();
        let value = r#"{"streak":3,"问候":"小番茄，晚安","lastRun":"2026-12-27"}"#;
        set(&path, "growth.today", value).unwrap();
        assert_eq!(get(&path, "growth.today").unwrap().as_deref(), Some(value));
        set(&path, "onboarding.firstRun", "false").unwrap();
        assert_eq!(
            get(&path, "onboarding.firstRun").unwrap().as_deref(),
            Some("false")
        );
        set(&path, "ui.pet-pos", r#"{"x":12.5,"y":-3}"#).unwrap();
        assert_eq!(
            get(&path, "ui.pet-pos").unwrap().as_deref(),
            Some(r#"{"x":12.5,"y":-3}"#)
        );
        assert_eq!(get(&path, "growth.missing").unwrap(), None);
        cleanup(&path);
    }

    #[test]
    fn rejects_keys_outside_the_whitelist_or_with_illegal_characters() {
        let path = test_db();
        for key in [
            "settings.app",
            "app_settings",
            "growth",
            "",
            "GROWTH.today",
            "growth.a b",
            "growth.中文",
            "growth.x/y",
            "ui.pet pos",
            "growth.today\n",
        ] {
            assert!(set(&path, key, "true").is_err(), "accepted {key:?}");
            assert!(get(&path, key).is_err(), "read accepted {key:?}");
        }
        // 规则只约束前缀与字符集，所以前缀本身（如 `ui.`）是合法键。
        set(&path, "ui.", "true").unwrap();
        assert_eq!(get(&path, "ui.").unwrap().as_deref(), Some("true"));
        // 白名单前缀内的合法键在边界长度上仍然可用。
        let longest = format!("growth.{}", "a".repeat(MAX_KEY_BYTES - "growth.".len()));
        assert_eq!(longest.len(), MAX_KEY_BYTES);
        set(&path, &longest, "1").unwrap();
        assert_eq!(get(&path, &longest).unwrap().as_deref(), Some("1"));
        let too_long = format!("{longest}a");
        assert!(set(&path, &too_long, "1").is_err());
        let error = set(&path, "whatever.key", "true").unwrap_err();
        assert!(error.contains("未支持的键"), "unexpected message: {error}");
        cleanup(&path);
    }

    #[test]
    fn rejects_values_over_the_size_limit() {
        let path = test_db();
        let oversized = format!("\"{}\"", "a".repeat(MAX_VALUE_BYTES + 8));
        assert!(oversized.len() > MAX_VALUE_BYTES);
        let error = set(&path, "growth.big", &oversized).unwrap_err();
        assert!(error.contains("过大"), "unexpected message: {error}");
        // 恰好 256 KiB 的合法 JSON 仍可保存。
        let at_limit = format!("\"{}\"", "a".repeat(MAX_VALUE_BYTES - 2));
        assert_eq!(at_limit.len(), MAX_VALUE_BYTES);
        assert!(serde_json::from_str::<serde_json::Value>(&at_limit).is_ok());
        set(&path, "growth.max", &at_limit).unwrap();
        assert_eq!(
            get(&path, "growth.max").unwrap().as_deref(),
            Some(at_limit.as_str())
        );
        cleanup(&path);
    }

    #[test]
    fn rejects_invalid_json_and_empty_value() {
        let path = test_db();
        for value in [
            "",
            " ",
            "true false",
            "{",
            "{\"a\":1,}",
            "{\"a\":1}x",
            "中文",
        ] {
            assert!(
                set(&path, "growth.today", value).is_err(),
                "accepted {value:?}"
            );
        }
        let empty = set(&path, "growth.today", "").unwrap_err();
        assert!(empty.contains("JSON"), "unexpected message: {empty}");
        cleanup(&path);
    }

    #[test]
    fn valid_json_overwrites_are_idempotent_and_last_value_wins() {
        let path = test_db();
        let first = r#"{"round":1}"#;
        let second = r#"{"round":2,"note":"第二轮"}"#;
        set(&path, "growth.today", first).unwrap();
        set(&path, "growth.today", first).unwrap();
        assert_eq!(get(&path, "growth.today").unwrap().as_deref(), Some(first));
        set(&path, "growth.today", second).unwrap();
        assert_eq!(get(&path, "growth.today").unwrap().as_deref(), Some(second));
        set(&path, "growth.today", second).unwrap();
        assert_eq!(get(&path, "growth.today").unwrap().as_deref(), Some(second));
        set(&path, "growth.today", "null").unwrap();
        assert_eq!(get(&path, "growth.today").unwrap().as_deref(), Some("null"));
        cleanup(&path);
    }
}
