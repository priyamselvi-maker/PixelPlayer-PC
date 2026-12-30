use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs;
use std::io::{Read, Write};
use std::path::PathBuf;
use std::time::Duration;
use tauri::{AppHandle, Emitter};

pub const CURRENT_VERSION: &str = env!("CARGO_PKG_VERSION");
pub const GITHUB_REPO: &str = "priyamselvi-maker/PixelPlayer-PC";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppUpdateInfo {
    pub current_version: String,
    pub latest_version: String,
    pub has_update: bool,
    pub release_notes: String,
    pub published_at: String,
    pub html_url: String,
    pub setup_name: Option<String>,
    pub setup_url: Option<String>,
    pub sums_url: Option<String>,
}

pub fn parse_semver(raw: &str) -> Option<(u64, u64, u64)> {
    let clean = raw.trim().trim_start_matches(['v', 'V']);
    let core = clean.split(['-', '+']).next()?;
    let mut parts = core.split('.');
    let major = parts.next()?.parse::<u64>().ok()?;
    let minor = parts.next()?.parse::<u64>().ok()?;
    let patch = parts.next().and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
    Some((major, minor, patch))
}

pub fn is_newer_version(current: &str, latest: &str) -> bool {
    match (parse_semver(current), parse_semver(latest)) {
        (Some(c), Some(l)) => l > c,
        _ => false,
    }
}

pub fn verify_sha256_against_sums(file_bytes: &[u8], sums_text: &str, asset_name: &str) -> Result<String, String> {
    let mut hasher = Sha256::new();
    hasher.update(file_bytes);
    let actual: String = hasher.finalize().iter().map(|b| format!("{b:02x}")).collect();

    let target = asset_name.trim().to_ascii_lowercase();
    for line in sums_text.lines() {
        let mut fields = line.split_whitespace();
        let Some(hash_hex) = fields.next() else { continue };
        let Some(name) = fields.next() else { continue };
        let clean_name = name.trim_start_matches('*').to_ascii_lowercase();
        if clean_name == target {
            if hash_hex.eq_ignore_ascii_case(&actual) {
                return Ok(actual);
            }
            return Err(format!(
                "SHA-256 mismatch for {asset_name}: expected {hash_hex}, got {actual}"
            ));
        }
    }
    Err(format!("SHA256SUMS.txt does not contain an entry for {asset_name}"))
}

pub fn check_latest_release() -> Result<AppUpdateInfo, String> {
    let client = reqwest::blocking::Client::builder()
        .user_agent(format!("PixelPlayer-PC/{CURRENT_VERSION} (https://github.com/{GITHUB_REPO})"))
        .timeout(Duration::from_secs(12))
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))?;

    let url = format!("https://api.github.com/repos/{GITHUB_REPO}/releases/latest");
    let resp = client
        .get(&url)
        .send()
        .map_err(|e| format!("Could not reach GitHub Releases: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("GitHub API returned HTTP {}", resp.status()));
    }
    let json: serde_json::Value = resp.json().map_err(|e| format!("Invalid GitHub JSON: {e}"))?;

    let latest_tag = json
        .get("tag_name")
        .and_then(|v| v.as_str())
        .unwrap_or(CURRENT_VERSION)
        .to_string();
    let release_notes = json
        .get("body")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let published_at = json
        .get("published_at")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let html_url = json
        .get("html_url")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();

    let mut setup_name = None;
    let mut setup_url = None;
    let mut sums_url = None;
    if let Some(assets) = json.get("assets").and_then(|v| v.as_array()) {
        for a in assets {
            let name = a.get("name").and_then(|v| v.as_str()).unwrap_or("");
            let dl = a.get("browser_download_url").and_then(|v| v.as_str()).unwrap_or("");
            let low = name.to_ascii_lowercase();
            if low.ends_with("-setup.exe") && low.contains("x64") {
                setup_name = Some(name.to_string());
                setup_url = Some(dl.to_string());
            } else if low == "sha256sums.txt" {
                sums_url = Some(dl.to_string());
            }
        }
    }

    Ok(AppUpdateInfo {
        current_version: CURRENT_VERSION.to_string(),
        has_update: is_newer_version(CURRENT_VERSION, &latest_tag),
        latest_version: latest_tag,
        release_notes,
        published_at,
        html_url,
        setup_name,
        setup_url,
        sums_url,
    })
}

pub fn download_verify_and_launch(
    app: &AppHandle,
    setup_url: &str,
    setup_name: &str,
    sums_url: &str,
) -> Result<PathBuf, String> {
    let client = reqwest::blocking::Client::builder()
        .user_agent(format!("PixelPlayer-PC/{CURRENT_VERSION}"))
        .timeout(Duration::from_secs(180))
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))?;

    let _ = app.emit("update-download-progress", serde_json::json!({
        "stage": "downloading",
        "pct": 0,
        "downloadedBytes": 0,
        "totalBytes": 0,
    }));

    let mut resp = client
        .get(setup_url)
        .send()
        .map_err(|e| format!("Download installer failed: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("Installer download HTTP {}", resp.status()));
    }
    let total = resp.content_length().unwrap_or(0);
    let mut bytes = Vec::with_capacity(if total > 0 { total as usize } else { 8 * 1024 * 1024 });
    let mut buf = [0u8; 64 * 1024];
    let mut last_pct = 0u64;
    loop {
        let n = resp.read(&mut buf).map_err(|e| format!("Read stream failed: {e}"))?;
        if n == 0 {
            break;
        }
        bytes.extend_from_slice(&buf[..n]);
        let pct = if total > 0 { (bytes.len() as u64 * 100) / total } else { 0 };
        if pct >= last_pct + 2 || bytes.len() == total as usize {
            last_pct = pct;
            let _ = app.emit("update-download-progress", serde_json::json!({
                "stage": "downloading",
                "pct": pct.min(99),
                "downloadedBytes": bytes.len(),
                "totalBytes": total,
            }));
        }
    }

    let _ = app.emit("update-download-progress", serde_json::json!({
        "stage": "verifying",
        "pct": 99,
        "downloadedBytes": bytes.len(),
        "totalBytes": total,
    }));

    let sums_text = client
        .get(sums_url)
        .send()
        .map_err(|e| format!("Download SHA256SUMS.txt failed: {e}"))?
        .text()
        .map_err(|e| format!("Read SHA256SUMS.txt failed: {e}"))?;

    verify_sha256_against_sums(&bytes, &sums_text, setup_name)?;

    let temp_dir = std::env::temp_dir().join("PixelPlayerUpdate");
    fs::create_dir_all(&temp_dir).map_err(|e| format!("create update dir: {e}"))?;
    let installer_path = temp_dir.join(setup_name);
    let mut out = fs::File::create(&installer_path).map_err(|e| format!("create installer file: {e}"))?;
    out.write_all(&bytes).map_err(|e| format!("write installer file: {e}"))?;
    drop(out);

    let _ = app.emit("update-download-progress", serde_json::json!({
        "stage": "launching",
        "pct": 100,
        "downloadedBytes": bytes.len(),
        "totalBytes": total,
    }));

    #[cfg(target_os = "windows")]
    {
        // Launch NSIS installer cleanly detached, then exit PixelPlayer so no file locks occur!
        let _ = std::process::Command::new(&installer_path)
            .spawn()
            .map_err(|e| format!("Launch installer failed: {e}"))?;
    }

    Ok(installer_path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn semver_comparison_works() {
        assert_eq!(parse_semver("v1.1.0"), Some((1, 1, 0)));
        assert_eq!(parse_semver("1.2.3-alpha.1"), Some((1, 2, 3)));
        assert!(is_newer_version("1.1.0", "v1.1.1"));
        assert!(is_newer_version("1.1.0", "v1.2.0"));
        assert!(is_newer_version("1.1.0", "v2.0.0"));
        assert!(!is_newer_version("1.1.0", "v1.1.0"));
        assert!(!is_newer_version("1.1.0", "v1.0.9"));
    }

    #[test]
    fn sha256_verifier_accepts_valid_and_rejects_tampered() {
        let data = b"pixelplayer-installer-payload";
        let mut h = Sha256::new();
        h.update(data);
        let hex: String = h.finalize().iter().map(|b| format!("{b:02x}")).collect();
        let sums = format!("{hex}  PixelPlayer-1.1.0-x64-Setup.exe\n");
        assert!(verify_sha256_against_sums(data, &sums, "PixelPlayer-1.1.0-x64-Setup.exe").is_ok());
        assert!(verify_sha256_against_sums(b"tampered!", &sums, "PixelPlayer-1.1.0-x64-Setup.exe").is_err());
        assert!(verify_sha256_against_sums(data, &sums, "Missing.exe").is_err());
    }
}
