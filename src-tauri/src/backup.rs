//! Database backups, export and restore.
//!
//! A consistent copy is taken with `VACUUM INTO` before the first data change of
//! each local day. Every backup gets a JSON manifest with the schema and app
//! versions, creation time, SHA-256, source and note. Only the newest seven are
//! kept, and pruning only ever touches files directly inside the app's own
//! backup folder that carry the app's prefix.

use crate::{clock, database};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::Read,
    path::{Path, PathBuf},
    sync::Mutex,
};

pub const MAX_BACKUPS: usize = 7;
const PREFIX: &str = "little-tomato-";
const MAX_IMPORT_BYTES: u64 = 512 * 1024 * 1024;
const MAX_MANIFEST_BYTES: u64 = 1024 * 1024;

/// Databases whose pages are currently being replaced. Other databases in the
/// same process (parallel tests, or a second isolated profile) are unaffected.
static RESTORING: Mutex<Vec<PathBuf>> = Mutex::new(Vec::new());

pub fn is_restoring(path: &Path) -> bool {
    RESTORING
        .lock()
        .map(|paths| paths.iter().any(|candidate| candidate == path))
        .unwrap_or(false)
}

struct RestoreGuard {
    path: PathBuf,
}
impl RestoreGuard {
    fn new(path: &Path) -> Self {
        if let Ok(mut paths) = RESTORING.lock() {
            paths.push(path.to_path_buf());
        }
        Self {
            path: path.to_path_buf(),
        }
    }
}
impl Drop for RestoreGuard {
    fn drop(&mut self) {
        if let Ok(mut paths) = RESTORING.lock()
            && let Some(index) = paths.iter().position(|candidate| candidate == &self.path)
        {
            paths.remove(index);
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Manifest {
    pub file: String,
    pub app_version: String,
    pub schema_version: i64,
    pub created_at_ms: i64,
    pub created_at_local: String,
    pub sha256: String,
    pub source: String,
    pub note: String,
}

/// A backup as shown in the settings panel.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupEntry {
    pub file_name: String,
    pub app_version: Option<String>,
    pub schema_version: Option<i64>,
    pub created_at_ms: Option<i64>,
    pub created_at_local: Option<String>,
    pub sha256: Option<String>,
    pub source: Option<String>,
    pub note: Option<String>,
    pub size_bytes: u64,
    pub valid: bool,
    pub problem: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreOutcome {
    pub restored_file: String,
    pub safety_backup: String,
    pub schema_version: i64,
}

/// Backups live next to the database, in `data/backups/`.
pub fn backup_dir(path: &Path) -> PathBuf {
    path.parent()
        .unwrap_or_else(|| Path::new("."))
        .join("backups")
}

fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as i64
}

fn sha256_file(path: &Path) -> Result<String, String> {
    let mut file = fs::File::open(path).map_err(|e| e.to_string())?;
    let mut hasher = Sha256::new();
    let mut buffer = [0u8; 64 * 1024];
    loop {
        let read = file.read(&mut buffer).map_err(|e| e.to_string())?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }
    let digest = hasher.finalize();
    let mut hex = String::with_capacity(digest.len() * 2);
    for byte in digest {
        use std::fmt::Write as _;
        let _ = write!(&mut hex, "{byte:02x}");
    }
    Ok(hex)
}

fn schema_version(path: &Path) -> Result<i64, String> {
    database::open(path)?
        .query_row("PRAGMA user_version", [], |row| row.get(0))
        .map_err(|e| e.to_string())
}

fn sanitize(value: &str) -> String {
    let cleaned: String = value
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '-'
            }
        })
        .collect();
    if cleaned.is_empty() {
        "backup".into()
    } else {
        cleaned
    }
}

fn is_backup_name(name: &str) -> bool {
    name.starts_with(PREFIX) && name.ends_with(".sqlite3")
}

fn write_manifest(target: &Path, manifest: &Manifest) -> Result<(), String> {
    let manifest_path = target.with_extension("json");
    let manifest_temp = manifest_path.with_extension("json.tmp");
    let json = serde_json::to_string_pretty(manifest).map_err(|e| e.to_string())?;
    let written =
        fs::write(&manifest_temp, json).and_then(|_| fs::rename(&manifest_temp, &manifest_path));
    if let Err(error) = written {
        let _ = fs::remove_file(&manifest_temp);
        return Err(error.to_string());
    }
    Ok(())
}

/// Write a consistent backup to an explicit path, with a manifest sidecar.
fn create_into(db_path: &Path, target: &Path, source: &str, note: &str) -> Result<PathBuf, String> {
    let parent = target.parent().ok_or_else(|| "备份路径无效".to_string())?;
    fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    let version = schema_version(db_path)?;
    let now = clock::local_now();
    let temp = parent.join(format!(
        ".{}.tmp",
        target
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or("backup")
    ));
    let _ = fs::remove_file(&temp);
    let connection = database::open(db_path)?;
    connection
        .execute("VACUUM INTO ?1", [temp.to_string_lossy().as_ref()])
        .map_err(|e| e.to_string())?;
    drop(connection);
    // Export may target an existing file the user chose to overwrite.
    if target.exists() {
        fs::remove_file(target).map_err(|e| e.to_string())?;
    }
    if let Err(error) = fs::rename(&temp, target) {
        let _ = fs::remove_file(&temp);
        return Err(error.to_string());
    }

    let manifest = (|| -> Result<Manifest, String> {
        Ok(Manifest {
            file: target
                .file_name()
                .and_then(|name| name.to_str())
                .unwrap_or("")
                .to_string(),
            app_version: env!("CARGO_PKG_VERSION").to_string(),
            schema_version: version,
            created_at_ms: now_ms(),
            created_at_local: now.iso_local(),
            sha256: sha256_file(target)?,
            source: source.to_string(),
            note: note.to_string(),
        })
    })();
    let manifest = match manifest {
        Ok(manifest) => manifest,
        Err(error) => {
            let _ = fs::remove_file(target);
            return Err(error);
        }
    };
    if let Err(error) = write_manifest(target, &manifest) {
        let _ = fs::remove_file(target);
        return Err(error);
    }
    Ok(target.to_path_buf())
}

/// Create a backup in the given directory without pruning yet.
fn create_in_dir(
    path: &Path,
    directory: &Path,
    source: &str,
    note: &str,
) -> Result<PathBuf, String> {
    let now = clock::local_now();
    let base = format!("{PREFIX}{}-{}", now.stamp(), sanitize(source));
    // The sequence keeps names unique within one millisecond and sortable.
    let mut sequence = 0u32;
    let target = loop {
        let candidate = directory.join(format!("{base}-{sequence:04}.sqlite3"));
        if !candidate.exists() {
            break candidate;
        }
        sequence = sequence
            .checked_add(1)
            .ok_or_else(|| "备份编号已用尽".to_string())?;
    };
    create_into(path, &target, source, note)
}

/// Create a consistent backup in the app's backup folder and return its path.
pub fn create(path: &Path, source: &str, note: &str) -> Result<PathBuf, String> {
    let directory = backup_dir(path);
    fs::create_dir_all(&directory).map_err(|e| e.to_string())?;
    let directory = fs::canonicalize(&directory).map_err(|e| e.to_string())?;
    let target = create_in_dir(path, &directory, source, note)?;
    prune(&directory)?;
    Ok(target)
}

/// Delete old backups beyond [`MAX_BACKUPS`].
///
/// Only files directly inside the verified backup directory whose names match
/// the app's own pattern are considered. Manifests of removed backups go with
/// them; anything else in the folder is left alone.
pub fn prune(directory: &Path) -> Result<(), String> {
    let canonical = fs::canonicalize(directory).map_err(|e| e.to_string())?;
    let mut backups: Vec<PathBuf> = fs::read_dir(&canonical)
        .map_err(|e| e.to_string())?
        .filter_map(Result::ok)
        .map(|entry| entry.path())
        .filter(|path| {
            path.parent() == Some(canonical.as_path())
                && path
                    .file_name()
                    .and_then(|name| name.to_str())
                    .is_some_and(is_backup_name)
        })
        .collect();
    backups.sort();
    if backups.len() <= MAX_BACKUPS {
        return Ok(());
    }
    for old in &backups[..backups.len() - MAX_BACKUPS] {
        fs::remove_file(old).map_err(|e| e.to_string())?;
        let _ = fs::remove_file(old.with_extension("json"));
    }
    Ok(())
}

fn has_backup_for_today(directory: &Path, today: &str) -> bool {
    let prefix = format!("{PREFIX}{today}-");
    fs::read_dir(directory)
        .map(|entries| {
            entries.filter_map(Result::ok).any(|entry| {
                let name = entry.file_name();
                let name = name.to_string_lossy();
                name.starts_with(&prefix) && name.ends_with(".sqlite3")
            })
        })
        .unwrap_or(false)
}

/// Take one automatic backup per local day, before the first data change.
pub fn ensure_daily(path: &Path) -> Result<Option<PathBuf>, String> {
    if is_restoring(path) {
        return Ok(None);
    }
    let directory = backup_dir(path);
    let today = clock::local_now().date();
    if has_backup_for_today(&directory, &today) {
        return Ok(None);
    }
    create(path, "auto", "daily first data change").map(Some)
}

fn read_manifest(backup: &Path) -> Result<Manifest, String> {
    let manifest_path = backup.with_extension("json");
    let metadata =
        fs::metadata(&manifest_path).map_err(|_| "找不到这个备份的清单。".to_string())?;
    if !metadata.is_file() || metadata.len() > MAX_MANIFEST_BYTES {
        return Err("备份清单无效或过大。".into());
    }
    let text =
        fs::read_to_string(&manifest_path).map_err(|_| "找不到这个备份的清单。".to_string())?;
    serde_json::from_str(&text).map_err(|_| "备份清单无法读取。".to_string())
}

fn inspect(backup: &Path) -> Result<Manifest, String> {
    let manifest = read_manifest(backup)?;
    let actual = sha256_file(backup)?;
    if actual != manifest.sha256 {
        return Err("备份文件的 SHA-256 与清单不一致。".into());
    }
    Ok(manifest)
}

fn check_integrity(backup: &Path, expected_schema: i64) -> Result<(), String> {
    let connection =
        rusqlite::Connection::open_with_flags(backup, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)
            .map_err(|e| e.to_string())?;
    let integrity: String = connection
        .query_row("PRAGMA integrity_check", [], |row| row.get(0))
        .map_err(|e| e.to_string())?;
    if integrity != "ok" {
        return Err("备份文件未通过完整性检查。".into());
    }
    let version: i64 = connection
        .query_row("PRAGMA user_version", [], |row| row.get(0))
        .map_err(|e| e.to_string())?;
    if version != expected_schema {
        return Err("备份文件与清单的 schema 版本不一致。".into());
    }
    Ok(())
}

/// List backups, newest first. Broken backups stay visible with a reason.
pub fn list(path: &Path) -> Vec<BackupEntry> {
    let directory = backup_dir(path);
    let mut entries = Vec::new();
    let Ok(read_dir) = fs::read_dir(&directory) else {
        return entries;
    };
    for entry in read_dir.filter_map(Result::ok) {
        let file = entry.path();
        let Some(name) = file
            .file_name()
            .and_then(|n| n.to_str())
            .map(str::to_string)
        else {
            continue;
        };
        if !is_backup_name(&name) {
            continue;
        }
        let size_bytes = fs::metadata(&file).map(|m| m.len()).unwrap_or(0);
        match inspect(&file) {
            Ok(manifest) => {
                let supported = manifest.schema_version <= database::schema_version();
                entries.push(BackupEntry {
                    file_name: name,
                    app_version: Some(manifest.app_version),
                    schema_version: Some(manifest.schema_version),
                    created_at_ms: Some(manifest.created_at_ms),
                    created_at_local: Some(manifest.created_at_local),
                    sha256: Some(manifest.sha256),
                    source: Some(manifest.source),
                    note: Some(manifest.note),
                    size_bytes,
                    valid: supported,
                    problem: if supported {
                        None
                    } else {
                        Some("备份来自更新版本的小番茄".into())
                    },
                });
            }
            Err(error) => entries.push(BackupEntry {
                file_name: name,
                app_version: None,
                schema_version: None,
                created_at_ms: None,
                created_at_local: None,
                sha256: None,
                source: None,
                note: None,
                size_bytes,
                valid: false,
                problem: Some(error),
            }),
        }
    }
    entries.sort_by(|a, b| b.file_name.cmp(&a.file_name));
    entries
}

fn resolve_backup(path: &Path, file_name: &str) -> Result<(PathBuf, Manifest), String> {
    if file_name.contains(['/', '\\']) || file_name.contains("..") || !is_backup_name(file_name) {
        return Err("备份文件名无效。".into());
    }
    let directory =
        fs::canonicalize(backup_dir(path)).map_err(|_| "还没有备份目录。".to_string())?;
    let candidate = directory.join(file_name);
    if candidate.parent() != Some(directory.as_path()) || !candidate.is_file() {
        return Err("找不到这个备份。".into());
    }
    let manifest = inspect(&candidate)?;
    if manifest.schema_version > database::schema_version() {
        return Err("这个备份来自更新版本的小番茄，请先升级程序。".into());
    }
    check_integrity(&candidate, manifest.schema_version)?;
    Ok((candidate, manifest))
}

fn resolve_external(db_path: &Path, source: &Path) -> Result<(PathBuf, Manifest), String> {
    if !source
        .extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| extension.eq_ignore_ascii_case("sqlite3"))
    {
        return Err("请选择小番茄导出的 .sqlite3 备份。".into());
    }
    let backup = fs::canonicalize(source).map_err(|_| "找不到这个备份文件。".to_string())?;
    let metadata = fs::metadata(&backup).map_err(|e| e.to_string())?;
    if !metadata.is_file() || metadata.len() == 0 {
        return Err("备份文件无效。".into());
    }
    if metadata.len() > MAX_IMPORT_BYTES {
        return Err("备份文件超过 512 MB，无法导入。".into());
    }
    let is_live_database = fs::canonicalize(db_path)
        .map(|current| current == backup)
        .unwrap_or(db_path == backup.as_path());
    if is_live_database {
        return Err("不能恢复正在使用的数据库，请选择导出的备份文件。".into());
    }
    // The manifest's original file name is deliberately not compared with the
    // selected name: a database and its sidecar may be renamed together.
    let manifest = inspect(&backup)?;
    if manifest.schema_version > database::schema_version() {
        return Err("这个备份来自更新版本的小番茄，请先升级程序。".into());
    }
    check_integrity(&backup, manifest.schema_version)?;
    Ok((backup, manifest))
}

/// Validate a portable export for the confirmation dialog without changing data.
pub fn inspect_external_file(db_path: &Path, source: &Path) -> Result<BackupEntry, String> {
    let (backup, manifest) = resolve_external(db_path, source)?;
    let size_bytes = fs::metadata(&backup)
        .map(|metadata| metadata.len())
        .unwrap_or(0);
    Ok(BackupEntry {
        file_name: backup.to_string_lossy().into_owned(),
        app_version: Some(manifest.app_version),
        schema_version: Some(manifest.schema_version),
        created_at_ms: Some(manifest.created_at_ms),
        created_at_local: Some(manifest.created_at_local),
        sha256: Some(manifest.sha256),
        source: Some(manifest.source),
        note: Some(manifest.note),
        size_bytes,
        valid: true,
        problem: None,
    })
}

/// Restore a named backup into the live database.
///
/// The backup is fully validated (manifest, SHA-256, integrity, schema) before
/// anything is touched. The current database is backed up first; if the online
/// restore or the follow-up migration fails, that safety copy is restored.
pub fn restore_file(db_path: &Path, file_name: &str) -> Result<RestoreOutcome, String> {
    let _guard = RestoreGuard::new(db_path);
    let (backup_path, manifest) = resolve_backup(db_path, file_name)?;
    restore_resolved(db_path, &backup_path, manifest)
}

/// Restore a portable export from any readable local path.
///
/// Validation is repeated here even if the file was previewed earlier.
pub fn restore_external_file(db_path: &Path, source: &Path) -> Result<RestoreOutcome, String> {
    let _guard = RestoreGuard::new(db_path);
    let (backup_path, manifest) = resolve_external(db_path, source)?;
    restore_resolved(db_path, &backup_path, manifest)
}

fn restore_resolved(
    db_path: &Path,
    backup_path: &Path,
    manifest: Manifest,
) -> Result<RestoreOutcome, String> {
    let directory = backup_dir(db_path);
    fs::create_dir_all(&directory).map_err(|e| e.to_string())?;
    let directory = fs::canonicalize(&directory).map_err(|e| e.to_string())?;
    // Do not prune yet: the backup being restored may be the oldest of seven
    // and pruning now could delete it before it is read.
    let safety = create_in_dir(
        db_path,
        &directory,
        "before-restore",
        &format!("before restoring {}", manifest.file),
    )?;
    let safety_name = safety
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("")
        .to_string();
    let restore_result = (|| -> Result<(), String> {
        {
            let mut destination = database::open(db_path)?;
            destination
                .restore(
                    rusqlite::MAIN_DB,
                    backup_path,
                    None::<fn(rusqlite::backup::Progress)>,
                )
                .map_err(|e| e.to_string())?;
            let integrity: String = destination
                .query_row("PRAGMA integrity_check", [], |row| row.get(0))
                .map_err(|e| e.to_string())?;
            if integrity != "ok" {
                return Err("恢复后的数据库未通过完整性检查。".into());
            }
        }
        // A backup made by an older version is brought up to the current schema.
        database::initialize(db_path)?;
        Ok(())
    })();
    if let Err(error) = restore_result {
        let rollback = (|| -> Result<(), String> {
            let mut destination = database::open(db_path)?;
            destination
                .restore(
                    rusqlite::MAIN_DB,
                    &safety,
                    None::<fn(rusqlite::backup::Progress)>,
                )
                .map_err(|e| e.to_string())?;
            Ok(())
        })();
        let _ = prune(&directory);
        return Err(match rollback {
            Ok(()) => format!("恢复失败，已回滚到恢复前的数据：{error}"),
            Err(rollback_error) => format!(
                "恢复失败，自动回滚也失败（{rollback_error}）；恢复前的备份在 {}：{error}",
                safety.display()
            ),
        });
    }
    let _ = prune(&directory);
    Ok(RestoreOutcome {
        restored_file: manifest.file,
        safety_backup: safety_name,
        schema_version: database::schema_version(),
    })
}

/// Write a portable copy at a user-chosen path, with a manifest sidecar.
pub fn export_file(db_path: &Path, destination: &Path) -> Result<PathBuf, String> {
    if destination == db_path {
        return Err("不能覆盖正在使用的数据库。".into());
    }
    if let (Ok(a), Ok(b)) = (fs::canonicalize(db_path), fs::canonicalize(destination))
        && a == b
    {
        return Err("不能覆盖正在使用的数据库。".into());
    }
    create_into(db_path, destination, "manual", "manual export")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::database;

    fn test_db() -> PathBuf {
        static NEXT_ID: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        let root = std::env::temp_dir().join(format!(
            "little-tomato-backup-{}-{}-{}",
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

    fn backups(path: &Path) -> Vec<PathBuf> {
        let mut found: Vec<PathBuf> = fs::read_dir(backup_dir(path))
            .unwrap()
            .filter_map(Result::ok)
            .map(|entry| entry.path())
            .filter(|p| {
                p.file_name()
                    .and_then(|n| n.to_str())
                    .is_some_and(is_backup_name)
            })
            .collect();
        found.sort();
        found
    }

    #[test]
    fn a_backup_is_consistent_and_carries_a_manifest() {
        let path = test_db();
        database::set_setting(&path, "note", "before-backup").unwrap();
        let backup = create(&path, "manual", "test backup").unwrap();
        assert!(backup.exists());
        let checksum = sha256_file(&backup).unwrap();
        // Open read-only: the manifest hashes the bytes as stored.
        let connection = rusqlite::Connection::open_with_flags(
            &backup,
            rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY,
        )
        .unwrap();
        let note: String = connection
            .query_row("SELECT value FROM settings WHERE key='note'", [], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(note, "before-backup");
        drop(connection);
        let manifest: serde_json::Value =
            serde_json::from_str(&fs::read_to_string(backup.with_extension("json")).unwrap())
                .unwrap();
        assert_eq!(manifest["appVersion"], env!("CARGO_PKG_VERSION"));
        assert_eq!(manifest["schemaVersion"], 3);
        assert_eq!(manifest["source"], "manual");
        assert_eq!(manifest["note"], "test backup");
        assert_eq!(manifest["sha256"], checksum);
        assert!(manifest["createdAtMs"].as_i64().unwrap() > 0);
        assert!(
            manifest["createdAtLocal"]
                .as_str()
                .unwrap()
                .starts_with("20")
        );
        assert_eq!(
            manifest["file"],
            backup.file_name().unwrap().to_str().unwrap()
        );
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn daily_backup_happens_once_per_day() {
        let path = test_db();
        let first = ensure_daily(&path).unwrap();
        assert!(first.is_some());
        let second = ensure_daily(&path).unwrap();
        assert!(second.is_none());
        assert_eq!(backups(&path).len(), 1);
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn retention_keeps_the_newest_seven_and_leaves_foreign_files() {
        let path = test_db();
        for _ in 0..9 {
            create(&path, "manual", "rotation").unwrap();
        }
        let kept = backups(&path);
        assert_eq!(kept.len(), MAX_BACKUPS);
        let manifests = fs::read_dir(backup_dir(&path))
            .unwrap()
            .filter_map(Result::ok)
            .filter(|entry| entry.path().extension().and_then(|e| e.to_str()) == Some("json"))
            .count();
        assert_eq!(manifests, MAX_BACKUPS);

        // Files that are not ours survive pruning.
        let foreign = backup_dir(&path).join("notes.txt");
        fs::write(&foreign, "keep me").unwrap();
        let other = backup_dir(&path).join("other.sqlite3");
        fs::write(&other, "not ours").unwrap();
        prune(&backup_dir(&path)).unwrap();
        assert!(foreign.exists());
        assert!(other.exists());
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn a_failed_backup_does_not_block_data_writes() {
        let path = test_db();
        // Occupy the backup directory path with a file so creating it fails.
        fs::write(backup_dir(&path), b"not a directory").unwrap();
        database::set_setting(&path, "still", "writable").unwrap();
        assert_eq!(
            database::setting(&path, "still").unwrap().as_deref(),
            Some("writable")
        );
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn export_writes_a_backup_and_manifest_at_the_chosen_path() {
        let path = test_db();
        database::set_setting(&path, "exported", "yes").unwrap();
        let destination = path.parent().unwrap().join("picked/export.sqlite3");
        let written = export_file(&path, &destination).unwrap();
        assert_eq!(written, destination);
        assert!(destination.exists());
        let manifest: Manifest =
            serde_json::from_str(&fs::read_to_string(destination.with_extension("json")).unwrap())
                .unwrap();
        assert_eq!(manifest.sha256, sha256_file(&destination).unwrap());
        assert_eq!(manifest.source, "manual");
        assert_eq!(manifest.note, "manual export");
        assert_eq!(manifest.file, "export.sqlite3");
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn list_is_newest_first_and_flags_a_broken_backup() {
        let path = test_db();
        let first = create(&path, "manual", "one").unwrap();
        let second = create(&path, "manual", "two").unwrap();
        let entries = list(&path);
        assert_eq!(entries.len(), 2);
        assert_eq!(
            entries[0].file_name,
            second.file_name().unwrap().to_str().unwrap()
        );
        assert_eq!(
            entries[1].file_name,
            first.file_name().unwrap().to_str().unwrap()
        );
        assert!(entries.iter().all(|entry| entry.valid));

        // Corrupt one file without touching its manifest.
        fs::write(&first, b"broken").unwrap();
        let entries = list(&path);
        let broken = entries
            .iter()
            .find(|entry| entry.file_name == first.file_name().unwrap().to_str().unwrap())
            .unwrap();
        assert!(!broken.valid);
        assert!(broken.problem.as_deref().unwrap().contains("SHA-256"));
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn restore_replaces_live_data_and_keeps_a_safety_backup() {
        let path = test_db();
        database::set_setting(&path, "state", "A").unwrap();
        let backup = create(&path, "manual", "state A").unwrap();
        let name = backup.file_name().unwrap().to_str().unwrap().to_string();
        database::set_setting(&path, "state", "B").unwrap();

        let outcome = restore_file(&path, &name).unwrap();
        assert_eq!(outcome.restored_file, name);
        assert_eq!(outcome.schema_version, database::schema_version());
        assert_eq!(
            database::setting(&path, "state").unwrap().as_deref(),
            Some("A")
        );
        let safety = backup_dir(&path).join(&outcome.safety_backup);
        assert!(safety.exists());
        let connection = rusqlite::Connection::open_with_flags(
            &safety,
            rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY,
        )
        .unwrap();
        let state: String = connection
            .query_row("SELECT value FROM settings WHERE key='state'", [], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(state, "B");
        drop(connection);
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn restoring_the_oldest_of_seven_does_not_prune_it_before_reading() {
        let path = test_db();
        database::set_setting(&path, "state", "old").unwrap();
        let oldest = create(&path, "manual", "oldest").unwrap();
        database::set_setting(&path, "state", "new").unwrap();
        for _ in 1..MAX_BACKUPS {
            create(&path, "manual", "newer").unwrap();
        }
        assert_eq!(backups(&path).len(), MAX_BACKUPS);
        let name = oldest.file_name().unwrap().to_str().unwrap().to_string();
        let outcome = restore_file(&path, &name).unwrap();
        assert_eq!(
            database::setting(&path, "state").unwrap().as_deref(),
            Some("old")
        );
        assert!(backup_dir(&path).join(&outcome.safety_backup).exists());
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn restore_rejects_traversal_corruption_and_newer_schemas() {
        let path = test_db();
        database::set_setting(&path, "state", "A").unwrap();
        let backup = create(&path, "manual", "state A").unwrap();
        let name = backup.file_name().unwrap().to_str().unwrap().to_string();
        database::set_setting(&path, "state", "B").unwrap();

        assert!(restore_file(&path, "../outside.sqlite3").is_err());
        assert!(restore_file(&path, "missing.sqlite3").is_err());

        // A checksum mismatch is refused before the live database is touched.
        let manifest_path = backup.with_extension("json");
        let mut manifest: Manifest =
            serde_json::from_str(&fs::read_to_string(&manifest_path).unwrap()).unwrap();
        manifest.sha256 = "0".repeat(64);
        fs::write(&manifest_path, serde_json::to_string(&manifest).unwrap()).unwrap();
        assert!(restore_file(&path, &name).is_err());
        assert_eq!(
            database::setting(&path, "state").unwrap().as_deref(),
            Some("B")
        );

        // A manifest that claims a newer schema is refused too.
        manifest.schema_version = database::schema_version() + 1;
        fs::write(&manifest_path, serde_json::to_string(&manifest).unwrap()).unwrap();
        assert!(restore_file(&path, &name).is_err());
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn external_restore_accepts_a_renamed_export_and_keeps_a_safety_copy() {
        let path = test_db();
        database::set_setting(&path, "state", "exported").unwrap();
        let original = path.parent().unwrap().join("picked/original.sqlite3");
        export_file(&path, &original).unwrap();
        let renamed = path.parent().unwrap().join("picked/renamed.sqlite3");
        fs::rename(&original, &renamed).unwrap();
        fs::rename(
            original.with_extension("json"),
            renamed.with_extension("json"),
        )
        .unwrap();

        let preview = inspect_external_file(&path, &renamed).unwrap();
        assert!(preview.valid);
        assert_eq!(preview.schema_version, Some(database::schema_version()));
        database::set_setting(&path, "state", "current").unwrap();
        let outcome = restore_external_file(&path, &renamed).unwrap();
        assert_eq!(outcome.restored_file, "original.sqlite3");
        assert_eq!(
            database::setting(&path, "state").unwrap().as_deref(),
            Some("exported")
        );

        let safety = backup_dir(&path).join(outcome.safety_backup);
        let connection = rusqlite::Connection::open_with_flags(
            &safety,
            rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY,
        )
        .unwrap();
        let state: String = connection
            .query_row("SELECT value FROM settings WHERE key='state'", [], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(state, "current");
        drop(connection);
        assert!(renamed.exists());
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn external_restore_rejects_bad_inputs_before_touching_live_data() {
        let path = test_db();
        database::set_setting(&path, "state", "exported").unwrap();
        let destination = path.parent().unwrap().join("picked/export.sqlite3");
        export_file(&path, &destination).unwrap();
        database::set_setting(&path, "state", "current").unwrap();
        let backup_count = backups(&path).len();

        let live_error = restore_external_file(&path, &path).unwrap_err();
        assert!(live_error.contains("正在使用的数据库"));

        let missing_manifest = path.parent().unwrap().join("picked/missing.sqlite3");
        fs::copy(&destination, &missing_manifest).unwrap();
        assert!(inspect_external_file(&path, &missing_manifest).is_err());

        let manifest_path = destination.with_extension("json");
        let mut manifest: Manifest =
            serde_json::from_str(&fs::read_to_string(&manifest_path).unwrap()).unwrap();
        manifest.sha256 = "0".repeat(64);
        fs::write(&manifest_path, serde_json::to_string(&manifest).unwrap()).unwrap();
        assert!(restore_external_file(&path, &destination).is_err());
        assert_eq!(
            database::setting(&path, "state").unwrap().as_deref(),
            Some("current")
        );

        manifest.sha256 = sha256_file(&destination).unwrap();
        manifest.schema_version = database::schema_version() + 1;
        fs::write(&manifest_path, serde_json::to_string(&manifest).unwrap()).unwrap();
        assert!(restore_external_file(&path, &destination).is_err());
        assert_eq!(
            database::setting(&path, "state").unwrap().as_deref(),
            Some("current")
        );
        assert_eq!(backups(&path).len(), backup_count);
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }
}
