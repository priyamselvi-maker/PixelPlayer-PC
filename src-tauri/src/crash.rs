use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::{SystemTime, UNIX_EPOCH};

static CRASH_DIR: OnceLock<PathBuf> = OnceLock::new();

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CrashReport {
    pub id: String,
    pub timestamp_ms: u64,
    pub app_version: String,
    pub os_info: String,
    pub message: String,
    pub location: String,
    pub thread: String,
    pub backtrace: String,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

fn crash_dir_from(data_dir: &Path) -> PathBuf {
    data_dir.join("crash_reports")
}

/// Install a lightweight global panic hook that writes JSON crash reports to
/// `%APPDATA%\PixelPlayer\crash_reports\` without blocking teardown.
pub fn install_hook(data_dir: &Path) {
    let dir = crash_dir_from(data_dir);
    let _ = std::fs::create_dir_all(&dir);
    let _ = CRASH_DIR.set(dir);

    let prev = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        if let Some(dir) = CRASH_DIR.get() {
            let ts = now_ms();
            let message = if let Some(s) = info.payload().downcast_ref::<&str>() {
                (*s).to_string()
            } else if let Some(s) = info.payload().downcast_ref::<String>() {
                s.clone()
            } else {
                "Unknown panic payload".to_string()
            };
            let location = info
                .location()
                .map(|l| format!("{}:{}:{}", l.file(), l.line(), l.column()))
                .unwrap_or_else(|| "unknown".to_string());
            let thread = std::thread::current()
                .name()
                .unwrap_or("unnamed")
                .to_string();
            let backtrace = std::backtrace::Backtrace::capture().to_string();
            let id = format!("crash_{ts}");
            let report = CrashReport {
                id: id.clone(),
                timestamp_ms: ts,
                app_version: env!("CARGO_PKG_VERSION").to_string(),
                os_info: format!("{} {}", std::env::consts::OS, std::env::consts::ARCH),
                message,
                location,
                thread,
                backtrace,
            };
            if let Ok(json) = serde_json::to_string_pretty(&report) {
                let _ = std::fs::create_dir_all(dir);
                let _ = std::fs::write(dir.join(format!("{id}.json")), json);
                prune_old_reports(dir, 20);
            }
        }
        prev(info);
    }));
}

fn prune_old_reports(dir: &Path, keep: usize) {
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    let mut files: Vec<(PathBuf, String)> = rd
        .flatten()
        .filter_map(|e| {
            let p = e.path();
            if p.extension().and_then(|s| s.to_str()) == Some("json") {
                let name = p.file_name()?.to_string_lossy().to_string();
                Some((p, name))
            } else {
                None
            }
        })
        .collect();
    if files.len() <= keep {
        return;
    }
    files.sort_by(|a, b| b.1.cmp(&a.1));
    for (p, _) in files.into_iter().skip(keep) {
        let _ = std::fs::remove_file(p);
    }
}

pub fn list_reports(data_dir: &Path) -> Vec<CrashReport> {
    let dir = crash_dir_from(data_dir);
    let Ok(rd) = std::fs::read_dir(&dir) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for entry in rd.flatten() {
        let p = entry.path();
        if p.extension().and_then(|s| s.to_str()) != Some("json") {
            continue;
        }
        if let Ok(raw) = std::fs::read_to_string(&p) {
            if let Ok(r) = serde_json::from_str::<CrashReport>(&raw) {
                out.push(r);
            }
        }
    }
    out.sort_by(|a, b| b.timestamp_ms.cmp(&a.timestamp_ms));
    out
}

pub fn clear_reports(data_dir: &Path) -> Result<usize, String> {
    let dir = crash_dir_from(data_dir);
    if !dir.exists() {
        return Ok(0);
    }
    let mut removed = 0usize;
    let rd = std::fs::read_dir(&dir).map_err(|e| format!("Read crash dir failed: {e}"))?;
    for entry in rd.flatten() {
        let p = entry.path();
        if p.extension().and_then(|s| s.to_str()) == Some("json")
            && std::fs::remove_file(&p).is_ok()
        {
            removed += 1;
        }
    }
    Ok(removed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn list_and_clear_crash_reports_roundtrip() {
        let tmp = std::env::temp_dir().join(format!("px_crash_test_{}", now_ms()));
        let dir = crash_dir_from(&tmp);
        std::fs::create_dir_all(&dir).unwrap();
        let r = CrashReport {
            id: "crash_1".into(),
            timestamp_ms: 1234,
            app_version: "1.1.0".into(),
            os_info: "windows x86_64".into(),
            message: "test".into(),
            location: "main.rs:1:1".into(),
            thread: "main".into(),
            backtrace: "".into(),
        };
        std::fs::write(dir.join("crash_1.json"), serde_json::to_string(&r).unwrap()).unwrap();
        let loaded = list_reports(&tmp);
        assert_eq!(loaded.len(), 1);
        assert_eq!(loaded[0].id, "crash_1");
        assert_eq!(clear_reports(&tmp).unwrap(), 1);
        assert!(list_reports(&tmp).is_empty());
        let _ = std::fs::remove_dir_all(&tmp);
    }
}
