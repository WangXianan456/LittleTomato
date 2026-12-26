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
    use std::fs;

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
