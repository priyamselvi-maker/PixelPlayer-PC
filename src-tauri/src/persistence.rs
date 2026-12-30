use crate::db::Database;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

/// Single canonical Windows data directory shared identically by installed `.exe`,
/// portable `.exe`, and all future updates: `%APPDATA%\PixelPlayer`.
pub fn canonical_data_dir() -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        if let Some(appdata) = std::env::var_os("APPDATA") {
            let p = PathBuf::from(appdata).join("PixelPlayer");
            let _ = fs::create_dir_all(&p);
            return p;
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        if let Some(xdg) = std::env::var_os("XDG_CONFIG_HOME") {
            let p = PathBuf::from(xdg).join("PixelPlayer");
            let _ = fs::create_dir_all(&p);
            return p;
        }
        if let Some(home) = std::env::var_os("HOME") {
            let p = PathBuf::from(home).join(".config").join("PixelPlayer");
            let _ = fs::create_dir_all(&p);
            return p;
        }
    }
    let fallback = std::env::temp_dir().join("PixelPlayer");
    let _ = fs::create_dir_all(&fallback);
    fallback
}

/// Candidate legacy Tauri identifier directories checked once on startup.
fn legacy_data_dirs(canonical: &Path) -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    #[cfg(target_os = "windows")]
    {
        if let Some(appdata) = std::env::var_os("APPDATA") {
            dirs.push(PathBuf::from(&appdata).join("com.pixelplayer.pc"));
        }
        if let Some(local) = std::env::var_os("LOCALAPPDATA") {
            dirs.push(PathBuf::from(&local).join("com.pixelplayer.pc"));
            dirs.push(PathBuf::from(&local).join("PixelPlayer"));
        }
    }
    dirs.into_iter().filter(|d| d != canonical && d.is_dir()).collect()
}

fn copy_dir_recursive_missing(src: &Path, dst: &Path) {
    let Ok(entries) = fs::read_dir(src) else { return };
    let _ = fs::create_dir_all(dst);
    for entry in entries.filter_map(|e| e.ok()) {
        let sp = entry.path();
        let dp = dst.join(entry.file_name());
        if sp.is_dir() {
            copy_dir_recursive_missing(&sp, &dp);
        } else if sp.is_file() && !dp.exists() {
            let _ = fs::copy(&sp, &dp);
        }
    }
}

/// One-time safe migration copying an older `pixelplayer.db`, `art/`, `art_overrides/`,
/// `profile_avatar.jpg`, and `settings.json` into `%APPDATA%\PixelPlayer` if not yet present.
/// Never deletes legacy files.
pub fn migrate_legacy_data_if_needed(canonical: &Path) -> Option<PathBuf> {
    let target_db = canonical.join("pixelplayer.db");
    let need_db = !target_db.is_file() || fs::metadata(&target_db).map(|m| m.len() < 4096).unwrap_or(true);
    if !need_db {
        return None;
    }

    for legacy in legacy_data_dirs(canonical) {
        let src_db = legacy.join("pixelplayer.db");
        if src_db.is_file() && fs::metadata(&src_db).map(|m| m.len() >= 4096).unwrap_or(false) {
            let _ = fs::create_dir_all(canonical);
            for suffix in ["", "-wal", "-shm"] {
                let s = legacy.join(format!("pixelplayer.db{suffix}"));
                let d = canonical.join(format!("pixelplayer.db{suffix}"));
                if s.is_file() {
                    let _ = fs::copy(&s, &d);
                }
            }
            for sub in ["art", "art_overrides"] {
                let sd = legacy.join(sub);
                if sd.is_dir() {
                    copy_dir_recursive_missing(&sd, &canonical.join(sub));
                }
            }
            for f in ["profile_avatar.jpg", "settings.json", "vault.bin"] {
                let sf = legacy.join(f);
                let df = canonical.join(f);
                if sf.is_file() && !df.exists() {
                    let _ = fs::copy(&sf, &df);
                }
            }
            return Some(legacy);
        }
    }
    None
}

/// Atomic crash-safe write-to-temp + sync + rename for `settings.json`.
pub fn write_atomic_json(path: &Path, json: &str) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("create dir: {e}"))?;
    }
    let tmp = path.with_extension("json.tmp");
    {
        let mut f = fs::File::create(&tmp).map_err(|e| format!("create tmp: {e}"))?;
        f.write_all(json.as_bytes()).map_err(|e| format!("write tmp: {e}"))?;
        let _ = f.sync_all();
    }
    if path.exists() {
        let _ = fs::remove_file(path);
    }
    fs::rename(&tmp, path).map_err(|e| format!("rename tmp: {e}"))?;
    Ok(())
}

pub fn save_settings_mirror(data_dir: &Path, key: &str, value_json: &str) -> Result<(), String> {
    let settings_path = data_dir.join("settings.json");
    let mut map: BTreeMap<String, String> = fs::read_to_string(&settings_path)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();
    map.insert(key.to_string(), value_json.to_string());
    let encoded = serde_json::to_string_pretty(&map).map_err(|e| format!("serialize settings: {e}"))?;
    write_atomic_json(&settings_path, &encoded)
}

pub fn load_settings_mirror(data_dir: &Path, key: &str) -> Option<String> {
    let settings_path = data_dir.join("settings.json");
    let raw = fs::read_to_string(settings_path).ok()?;
    let map: BTreeMap<String, String> = serde_json::from_str(&raw).ok()?;
    map.get(key).cloned()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PersistedBootstrap {
    pub data_dir: String,
    pub preferences_json: Option<String>,
    pub eq_json: Option<String>,
    pub session_json: Option<String>,
    pub setup_completed: bool,
    pub folder_count: usize,
    pub track_count: usize,
    pub secret_masks: BTreeMap<String, String>,
}

pub fn build_bootstrap(
    db: &Database,
    data_dir: &Path,
    secret_masks: BTreeMap<String, String>,
) -> PersistedBootstrap {
    let preferences_json = db
        .get_setting("preferences")
        .ok()
        .flatten()
        .or_else(|| load_settings_mirror(data_dir, "preferences"));
    let eq_json = db
        .get_setting("eq_settings")
        .ok()
        .flatten()
        .or_else(|| load_settings_mirror(data_dir, "eq_settings"));
    let session_json = db
        .get_setting("playback_session")
        .ok()
        .flatten()
        .or_else(|| load_settings_mirror(data_dir, "playback_session"));
    let folder_count = db.list_folders().map(|v| v.len()).unwrap_or(0);
    let track_count = db.list_tracks().map(|v| v.len()).unwrap_or(0);
    let explicit_done = db
        .get_setting("setup_completed")
        .ok()
        .flatten()
        .map(|s| s == "true" || s == "1")
        .unwrap_or(false)
        || preferences_json
            .as_deref()
            .and_then(|s| serde_json::from_str::<serde_json::Value>(s).ok())
            .and_then(|v| v.get("hasCompletedSetup").and_then(|b| b.as_bool()))
            .unwrap_or(false);

    PersistedBootstrap {
        data_dir: data_dir.to_string_lossy().to_string(),
        preferences_json,
        eq_json,
        session_json,
        setup_completed: explicit_done || folder_count > 0 || track_count > 0,
        folder_count,
        track_count,
        secret_masks,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn atomic_settings_and_folders_round_trip_without_overwrite() {
        let dir = std::env::temp_dir().join(format!("pp_persist_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();

        let db = Database::open(&dir.join("pixelplayer.db")).unwrap();
        db.add_folder("D:\\Music", "include").unwrap();
        let prefs = r#"{"themeMode":"amoled","hasCompletedSetup":true}"#;
        db.set_setting("preferences", prefs).unwrap();
        save_settings_mirror(&dir, "preferences", prefs).unwrap();
        db.set_setting("setup_completed", "true").unwrap();

        // Simulate app restart reopening canonical DB & atomic mirror
        drop(db);
        let db2 = Database::open(&dir.join("pixelplayer.db")).unwrap();
        let boot = build_bootstrap(&db2, &dir, BTreeMap::new());
        assert!(boot.setup_completed);
        assert_eq!(boot.folder_count, 1);
        assert_eq!(boot.preferences_json.as_deref(), Some(prefs));
        assert_eq!(load_settings_mirror(&dir, "preferences").as_deref(), Some(prefs));

        let _ = fs::remove_dir_all(&dir);
    }
}
