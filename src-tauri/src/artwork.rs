use crate::db::Database;
use crate::lyrics::{extract_core_title, is_label_artist, split_artist_title};
use crate::models::{CoverFetchLogEntry, Track};
use image::{imageops::FilterType, DynamicImage, GenericImageView, ImageFormat, Luma};
use parking_lot::{Condvar, Mutex};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{HashSet, VecDeque};
use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CoverCandidate {
    pub title: String,
    pub artist: String,
    pub album: String,
    pub source: String,
    pub preview_url: String,
    pub full_url: String,
    pub duration_ms: u64,
    #[serde(default)]
    pub score: i64,
}

static AUTO_CROP_ENABLED: AtomicBool = AtomicBool::new(true);
static COVER_LOGS: once_cell_logs::LogRing = once_cell_logs::LogRing::new();

mod once_cell_logs {
    use super::*;
    use std::sync::OnceLock;

    pub struct LogRing {
        inner: OnceLock<Mutex<VecDeque<CoverFetchLogEntry>>>,
    }

    impl LogRing {
        pub const fn new() -> Self {
            Self { inner: OnceLock::new() }
        }

        pub fn push(&self, entry: CoverFetchLogEntry) {
            let lock = self.inner.get_or_init(|| Mutex::new(VecDeque::with_capacity(120)));
            let mut q = lock.lock();
            if q.len() >= 100 {
                q.pop_back();
            }
            q.push_front(entry);
        }

        pub fn snapshot(&self) -> Vec<CoverFetchLogEntry> {
            self.inner
                .get()
                .map(|m| m.lock().iter().cloned().collect())
                .unwrap_or_default()
        }

        pub fn clear(&self) {
            if let Some(m) = self.inner.get() {
                m.lock().clear();
            }
        }
    }
}

pub fn get_cover_logs() -> Vec<CoverFetchLogEntry> {
    COVER_LOGS.snapshot()
}

pub fn clear_cover_logs() {
    COVER_LOGS.clear();
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

pub fn set_auto_crop_enabled(enabled: bool) {
    AUTO_CROP_ENABLED.store(enabled, Ordering::Relaxed);
}

const USER_AGENT: &str = "PixelPlayer-PC/1.0 (https://github.com/PixelPlayerHQ/PixelPlayer)";

fn build_client(timeout_secs: u64) -> Result<reqwest::blocking::Client, String> {
    reqwest::blocking::Client::builder()
        .user_agent(USER_AGENT)
        .timeout(Duration::from_secs(timeout_secs))
        .connect_timeout(Duration::from_secs(4))
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))
}

pub fn art_overrides_dir(data_dir: &Path) -> PathBuf {
    data_dir.join("art_overrides")
}

pub fn override_file_path(data_dir: &Path, track_id: i64) -> PathBuf {
    art_overrides_dir(data_dir).join(format!("{track_id}.jpg"))
}

/// Detect solid dark/black letterbox bars on 16:9 thumbnails (e.g. YouTube embeds)
/// and return a clean, square center-cropped image (max 900px) so covers never show black bars.
pub fn normalize_cover_bytes(raw: &[u8]) -> Option<(Vec<u8>, &'static str)> {
    let img = image::load_from_memory(raw).ok()?;
    let (w, h) = img.dimensions();
    if w < 16 || h < 16 {
        return None;
    }

    let cropped = if AUTO_CROP_ENABLED.load(Ordering::Relaxed) {
        crop_dark_bars(img)
    } else {
        img
    };
    let (cw, ch) = cropped.dimensions();
    let square = if (cw as f32 / ch as f32 - 1.0).abs() > 0.03 {
        let side = cw.min(ch);
        let x0 = (cw - side) / 2;
        let y0 = (ch - side) / 2;
        cropped.crop_imm(x0, y0, side, side)
    } else {
        cropped
    };

    let final_img = if square.width() > 900 || square.height() > 900 {
        square.resize(900, 900, FilterType::Triangle)
    } else {
        square
    };

    let mut out = Cursor::new(Vec::new());
    final_img.write_to(&mut out, ImageFormat::Jpeg).ok()?;
    Some((out.into_inner(), "jpg"))
}

fn is_dark_row(img: &DynamicImage, y: u32, w: u32) -> bool {
    let step = (w / 48).max(1);
    let mut sum_luma = 0u64;
    let mut max_ch = 0u8;
    let mut count = 0u64;
    for x in (0..w).step_by(step as usize) {
        let p = img.get_pixel(x, y);
        let l = (p[0] as u64 * 299 + p[1] as u64 * 587 + p[2] as u64 * 114) / 1000;
        sum_luma += l;
        max_ch = max_ch.max(p[0]).max(p[1]).max(p[2]);
        count += 1;
    }
    count > 0 && (sum_luma / count) < 20 && max_ch < 48
}

fn is_dark_col(img: &DynamicImage, x: u32, h: u32) -> bool {
    let step = (h / 48).max(1);
    let mut sum_luma = 0u64;
    let mut max_ch = 0u8;
    let mut count = 0u64;
    for y in (0..h).step_by(step as usize) {
        let p = img.get_pixel(x, y);
        let l = (p[0] as u64 * 299 + p[1] as u64 * 587 + p[2] as u64 * 114) / 1000;
        sum_luma += l;
        max_ch = max_ch.max(p[0]).max(p[1]).max(p[2]);
        count += 1;
    }
    count > 0 && (sum_luma / count) < 20 && max_ch < 48
}

fn crop_dark_bars(img: DynamicImage) -> DynamicImage {
    let (w, h) = img.dimensions();
    let max_trim_y = (h as f32 * 0.28) as u32;
    let max_trim_x = (w as f32 * 0.28) as u32;

    let mut top = 0u32;
    while top < max_trim_y && is_dark_row(&img, top, w) {
        top += 1;
    }
    let mut bottom = h;
    while bottom > h.saturating_sub(max_trim_y) && bottom > top + 32 && is_dark_row(&img, bottom - 1, w) {
        bottom -= 1;
    }

    let mut left = 0u32;
    while left < max_trim_x && is_dark_col(&img, left, h) {
        left += 1;
    }
    let mut right = w;
    while right > w.saturating_sub(max_trim_x) && right > left + 32 && is_dark_col(&img, right - 1, h) {
        right -= 1;
    }

    let cw = right.saturating_sub(left);
    let ch = bottom.saturating_sub(top);
    if cw >= w / 2 && ch >= h / 2 && (top > 4 || bottom < h - 4 || left > 4 || right < w - 4) {
        let _: Luma<u8> = Luma([0]);
        img.crop_imm(left, top, cw, ch)
    } else {
        img
    }
}

pub fn save_normalized_artwork(art_dir: &Path, raw: &[u8]) -> Option<String> {
    if raw.is_empty() {
        return None;
    }
    let (bytes, ext) = normalize_cover_bytes(raw).unwrap_or_else(|| {
        let e = if raw.starts_with(b"\x89PNG") { "png" } else { "jpg" };
        (raw.to_vec(), e)
    });
    let mut hasher = Sha256::new();
    hasher.update(&bytes);
    let digest = hasher.finalize();
    let hash: String = digest.iter().take(16).map(|b| format!("{b:02x}")).collect();
    let _ = std::fs::create_dir_all(art_dir);
    let out = art_dir.join(format!("{hash}.{ext}"));
    if !out.exists() {
        let _ = std::fs::write(&out, &bytes);
    }
    Some(hash)
}

/// Strictly verify an official downloaded image: valid JPEG/PNG/WebP, true square (0.95..=1.05), >= 400x400.
fn verify_official_image_bytes(raw: &[u8]) -> Result<(Vec<u8>, u32, u32), String> {
    let img = image::load_from_memory(raw).map_err(|e| format!("Invalid image bytes: {e}"))?;
    let (w, h) = img.dimensions();
    if w < 400 || h < 400 {
        return Err(format!("Resolution too low ({w}x{h})"));
    }
    let ratio = w as f32 / h.max(1) as f32;
    if !(0.95..=1.05).contains(&ratio) {
        return Err(format!("Non-square aspect ({w}x{h}, ratio {ratio:.2})"));
    }
    let out_img = if w > 900 || h > 900 {
        img.resize(900, 900, FilterType::Triangle)
    } else {
        img
    };
    let mut buf = Cursor::new(Vec::new());
    out_img
        .write_to(&mut buf, ImageFormat::Jpeg)
        .map_err(|e| format!("JPEG encode failed: {e}"))?;
    Ok((buf.into_inner(), out_img.width(), out_img.height()))
}

/// Save verified official bytes into content-addressed `art_dir/<hash>.jpg` AND canonical `art_overrides/<track_id>.jpg`.
fn persist_official_bytes(art_dir: &Path, track_id: i64, jpg_bytes: &[u8]) -> Result<String, String> {
    let mut hasher = Sha256::new();
    hasher.update(jpg_bytes);
    let digest = hasher.finalize();
    let hash: String = digest.iter().take(16).map(|b| format!("{b:02x}")).collect();
    std::fs::create_dir_all(art_dir).map_err(|e| format!("create art_dir: {e}"))?;
    let dest = art_dir.join(format!("{hash}.jpg"));
    if !dest.exists() {
        std::fs::write(&dest, jpg_bytes).map_err(|e| format!("write art: {e}"))?;
    }
    if let Some(data_dir) = art_dir.parent() {
        let ov_dir = art_overrides_dir(data_dir);
        let _ = std::fs::create_dir_all(&ov_dir);
        let _ = std::fs::write(override_file_path(data_dir, track_id), jpg_bytes);
    }
    Ok(hash)
}

/// Normalize every existing cached artwork file in `art_dir` so old letterboxed thumbnails become clean squares.
pub fn reprocess_cached_art_dir(art_dir: &Path) -> usize {
    let Ok(entries) = std::fs::read_dir(art_dir) else {
        return 0;
    };
    let mut fixed = 0usize;
    for e in entries.filter_map(|e| e.ok()) {
        let path = e.path();
        if !path.is_file() {
            continue;
        }
        let Ok(raw) = std::fs::read(&path) else {
            continue;
        };
        if let Some((clean_bytes, _)) = normalize_cover_bytes(&raw) {
            if std::fs::write(&path, clean_bytes).is_ok() {
                fixed += 1;
            }
        }
    }
    fixed
}

/// Return true if cached art file looks missing, low-res (< 400px), or non-square (YouTube thumbnail).
pub fn is_poor_cached_cover(art_dir: &Path, art_hash: Option<&str>) -> bool {
    let Some(h) = art_hash.filter(|s| !s.is_empty()) else {
        return true;
    };
    let Some(path) = crate::theme::find_art_file(art_dir, h) else {
        return true;
    };
    let Ok(bytes) = std::fs::read(&path) else {
        return true;
    };
    let Ok(img) = image::load_from_memory(&bytes) else {
        return true;
    };
    let (w, h) = img.dimensions();
    if w < 400 || h < 400 {
        return true;
    }
    let ratio = w as f32 / h.max(1) as f32;
    (ratio - 1.0).abs() > 0.14
}

/// Detect YouTube-rip indicators in raw track metadata/filename so even previously
/// square-cropped YouTube thumbnails get upgraded to official square album art.
pub fn has_youtube_rip_indicators(title: &str, artist: &str, path: &str) -> bool {
    let combined = format!(
        "{} {} {}",
        title.to_ascii_lowercase(),
        artist.to_ascii_lowercase(),
        Path::new(path)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_ascii_lowercase()
    );
    const RIP_MARKERS: &[&str] = &[
        "music video",
        "lyric video",
        "lyrics video",
        "video song",
        "full video",
        "official video",
        "official audio",
        "audio song",
        "teaser",
        "promo",
        "lyrical",
    ];
    if RIP_MARKERS.iter().any(|m| combined.contains(m)) {
        return true;
    }
    let a = artist.trim();
    !a.is_empty() && !a.eq_ignore_ascii_case("unknown artist") && is_label_artist(a)
}

/// Decide whether a track still needs an automatic official cover upgrade.
pub fn track_needs_auto_cover(art_dir: &Path, track: &Track, upgrade_poor: bool) -> bool {
    if track.art_source.as_deref() == Some("official") && track.art_hash.is_some() {
        return false;
    }
    if track.art_hash.is_none() || track.art_source.as_deref() == Some("missing") {
        return true;
    }
    if upgrade_poor {
        return track.art_source.as_deref() == Some("embedded_poor")
            || is_poor_cached_cover(art_dir, track.art_hash.as_deref())
            || has_youtube_rip_indicators(&track.title, &track.artist, &track.path);
    }
    false
}

fn norm_tokens(s: &str) -> Vec<String> {
    s.to_ascii_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { ' ' })
        .collect::<String>()
        .split_whitespace()
        .map(|w| w.to_string())
        .collect()
}

pub fn title_similarity_score(query: &str, candidate: &str) -> i64 {
    let qt = norm_tokens(query);
    let ct = norm_tokens(candidate);
    if qt.is_empty() || ct.is_empty() {
        return 0;
    }
    let ql = qt.join(" ");
    let cl = ct.join(" ");
    if ql == cl {
        return 60;
    }
    let matches = qt.iter().filter(|w| ct.iter().any(|cw| cw == *w)).count();
    let ratio = matches as f32 / qt.len() as f32;
    let base = (ratio * 46.0) as i64;
    let substr = if cl.contains(&ql) || ql.contains(&cl) { 12 } else { 0 };
    base + substr
}

/// Consensus scorer combining title similarity, duration closeness, artist/album match,
/// and official high-res provider quality. Higher is better.
pub fn score_cover_candidate(
    cand: &CoverCandidate,
    core_title: &str,
    clean_artist: &str,
    album_hint: &str,
    duration_ms: u64,
) -> i64 {
    let mut score = title_similarity_score(core_title, &cand.title);

    // Duration closeness (strong bonus within 4s, moderate within 10s, heavy penalty > 30s)
    if duration_ms > 0 && cand.duration_ms > 0 {
        let diff_s = (cand.duration_ms as i64 - duration_ms as i64).abs() / 1000;
        if diff_s <= 4 {
            score += 35;
        } else if diff_s <= 10 {
            score += 18;
        } else if diff_s <= 20 {
            score += 5;
        } else if diff_s > 30 {
            score -= 40;
        } else {
            score -= 12;
        }
    }

    // Artist & Album match bonuses (ignored when local metadata is empty or a label channel)
    let ah = clean_artist.trim().to_ascii_lowercase();
    if !ah.is_empty() && !is_label_artist(&ah) {
        let ca = cand.artist.to_ascii_lowercase();
        if ca.contains(&ah) || ah.contains(&ca) {
            score += 22;
        }
    }
    let alb = album_hint.trim().to_ascii_lowercase();
    if !alb.is_empty() && alb != "unknown album" && alb.len() > 2 {
        let calb = cand.album.to_ascii_lowercase();
        if calb.contains(&alb) || alb.contains(&calb) {
            score += 10;
        }
    }

    // Slight tie-break favoring 1000x1000 official CDN sources
    score += match cand.source.as_str() {
        "iTunes IN" => 6,
        "iTunes US" | "Deezer" => 4,
        "Saavn" => 2,
        _ => 0,
    };

    score
}

// ---- Individual Providers (all graceful, never panic) ----

fn query_itunes(country: &str, label: &'static str, q: &str) -> Vec<CoverCandidate> {
    let Ok(client) = build_client(6) else { return Vec::new() };
    let Ok(resp) = client
        .get("https://itunes.apple.com/search")
        .query(&[
            ("media", "music"),
            ("entity", "song"),
            ("country", country),
            ("limit", "8"),
            ("term", q),
        ])
        .send()
    else {
        return Vec::new();
    };
    if !resp.status().is_success() {
        return Vec::new();
    }
    let Ok(json) = resp.json::<serde_json::Value>() else { return Vec::new() };
    let Some(arr) = json.get("results").and_then(|v| v.as_array()) else { return Vec::new() };
    arr.iter()
        .filter_map(|item| {
            let u100 = item.get("artworkUrl100")?.as_str()?;
            Some(CoverCandidate {
                title: item.get("trackName").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                artist: item.get("artistName").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                album: item.get("collectionName").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                source: label.into(),
                preview_url: u100.replace("100x100bb", "300x300bb"),
                full_url: u100.replace("100x100bb", "1000x1000bb"),
                duration_ms: item.get("trackTimeMillis").and_then(|v| v.as_u64()).unwrap_or(0),
                score: 0,
            })
        })
        .collect()
}

fn query_deezer(q: &str) -> Vec<CoverCandidate> {
    let Ok(client) = build_client(6) else { return Vec::new() };
    let Ok(resp) = client
        .get("https://api.deezer.com/search")
        .query(&[("q", q), ("limit", "8")])
        .send()
    else {
        return Vec::new();
    };
    if !resp.status().is_success() {
        return Vec::new();
    }
    let Ok(json) = resp.json::<serde_json::Value>() else { return Vec::new() };
    let Some(arr) = json.get("data").and_then(|v| v.as_array()) else { return Vec::new() };
    arr.iter()
        .filter_map(|item| {
            let big = item
                .pointer("/album/cover_xl")
                .or_else(|| item.pointer("/album/cover_big"))
                .and_then(|v| v.as_str())?;
            let med = item.pointer("/album/cover_medium").and_then(|v| v.as_str()).unwrap_or(big);
            Some(CoverCandidate {
                title: item.get("title").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                artist: item.pointer("/artist/name").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                album: item.pointer("/album/title").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                source: "Deezer".into(),
                preview_url: med.to_string(),
                full_url: big.to_string(),
                duration_ms: item.get("duration").and_then(|v| v.as_u64()).unwrap_or(0) * 1000,
                score: 0,
            })
        })
        .collect()
}

fn query_saavn(q: &str) -> Vec<CoverCandidate> {
    let Ok(client) = build_client(6) else { return Vec::new() };
    let Ok(resp) = client
        .get("https://www.jiosaavn.com/api.php")
        .query(&[
            ("__call", "search.getResults"),
            ("_format", "json"),
            ("_marker", "0"),
            ("api_version", "4"),
            ("ctx", "web6dot0"),
            ("n", "8"),
            ("q", q),
        ])
        .send()
    else {
        return Vec::new();
    };
    if !resp.status().is_success() {
        return Vec::new();
    }
    let Ok(json) = resp.json::<serde_json::Value>() else { return Vec::new() };
    let Some(arr) = json.get("results").and_then(|v| v.as_array()) else { return Vec::new() };
    arr.iter()
        .filter_map(|item| {
            let raw_img = item.get("image").and_then(|v| v.as_str())?;
            let full = raw_img.replace("150x150", "500x500").replace("50x50", "500x500");
            let preview = raw_img.replace("150x150", "300x300");
            let dur_s = item
                .pointer("/more_info/duration")
                .and_then(|v| v.as_str())
                .and_then(|s| s.parse::<u64>().ok())
                .unwrap_or(0);
            let artist = item
                .pointer("/more_info/artistMap/primary_artists/0/name")
                .or_else(|| item.get("subtitle"))
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let album = item
                .pointer("/more_info/album")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            Some(CoverCandidate {
                title: item.get("title").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                artist,
                album,
                source: "Saavn".into(),
                preview_url: preview,
                full_url: full,
                duration_ms: dur_s * 1000,
                score: 0,
            })
        })
        .collect()
}

fn query_musicbrainz_caa(q: &str) -> Vec<CoverCandidate> {
    let Ok(client) = build_client(6) else { return Vec::new() };
    let Ok(resp) = client
        .get("https://musicbrainz.org/ws/2/recording/")
        .query(&[("query", q), ("fmt", "json"), ("limit", "5")])
        .send()
    else {
        return Vec::new();
    };
    if !resp.status().is_success() {
        return Vec::new();
    }
    let Ok(json) = resp.json::<serde_json::Value>() else { return Vec::new() };
    let Some(arr) = json.get("recordings").and_then(|v| v.as_array()) else { return Vec::new() };
    let mut out = Vec::new();
    for rec in arr {
        let Some(rel_id) = rec
            .pointer("/releases/0/id")
            .and_then(|v| v.as_str())
        else {
            continue;
        };
        let url = format!("https://coverartarchive.org/release/{rel_id}/front-500");
        out.push(CoverCandidate {
            title: rec.get("title").and_then(|v| v.as_str()).unwrap_or("").to_string(),
            artist: rec
                .pointer("/artist-credit/0/name")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string(),
            album: rec
                .pointer("/releases/0/title")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string(),
            source: "CAA".into(),
            preview_url: url.clone(),
            full_url: url,
            duration_ms: rec.get("length").and_then(|v| v.as_u64()).unwrap_or(0),
            score: 0,
        });
    }
    out
}

/// Query ALL 5 official cover providers concurrently and return ranked, deduplicated candidates.
pub fn search_official_covers_multi(
    query: &str,
    core_title: &str,
    artist_hint: &str,
    album_hint: &str,
    duration_ms: u64,
    limit: usize,
) -> Vec<CoverCandidate> {
    let q = query.trim();
    if q.is_empty() {
        return Vec::new();
    }
    let mut pooled: Vec<CoverCandidate> = Vec::with_capacity(32);
    thread::scope(|s| {
        let h_in = s.spawn(|| query_itunes("IN", "iTunes IN", q));
        let h_us = s.spawn(|| query_itunes("US", "iTunes US", q));
        let h_dz = s.spawn(|| query_deezer(q));
        let h_sv = s.spawn(|| query_saavn(q));
        let h_mb = s.spawn(|| query_musicbrainz_caa(q));
        if let Ok(v) = h_in.join() { pooled.extend(v); }
        if let Ok(v) = h_us.join() { pooled.extend(v); }
        if let Ok(v) = h_dz.join() { pooled.extend(v); }
        if let Ok(v) = h_sv.join() { pooled.extend(v); }
        if let Ok(v) = h_mb.join() { pooled.extend(v); }
    });

    let mut seen_urls = HashSet::new();
    let mut deduped: Vec<CoverCandidate> = Vec::new();
    for mut c in pooled {
        if c.full_url.is_empty() || !seen_urls.insert(c.full_url.clone()) {
            continue;
        }
        c.score = score_cover_candidate(&c, core_title, artist_hint, album_hint, duration_ms);
        deduped.push(c);
    }

    deduped.sort_by(|a, b| b.score.cmp(&a.score));
    deduped.truncate(limit);
    deduped
}

/// Public Tauri search API returning top 12 candidates from all 5 providers.
pub fn search_official_covers(query: &str, artist_hint: &str, duration_ms: u64) -> Result<Vec<CoverCandidate>, String> {
    let q = query.trim();
    if q.is_empty() {
        return Ok(Vec::new());
    }
    let clean_artist = if is_label_artist(artist_hint) { "" } else { artist_hint };
    Ok(search_official_covers_multi(q, q, clean_artist, "", duration_ms, 12))
}

/// Download a chosen official cover URL, verify/save override + hash cache, and optionally embed via `lofty`.
pub fn apply_cover_from_url(
    db: &Database,
    art_dir: &Path,
    track: &Track,
    url: &str,
    embed_into_file: bool,
) -> Result<String, String> {
    let client = build_client(12)?;
    let resp = client.get(url).send().map_err(|e| format!("Download art failed: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("Cover download HTTP {}", resp.status()));
    }
    let bytes = resp.bytes().map_err(|e| format!("Read art bytes: {e}"))?;
    let (jpg, _w, _h) = verify_official_image_bytes(&bytes)
        .or_else(|_| {
            normalize_cover_bytes(&bytes)
                .map(|(b, _)| (b, 0, 0))
                .ok_or_else(|| "Invalid image data".to_string())
        })?;
    let hash = persist_official_bytes(art_dir, track.id, &jpg)?;

    if embed_into_file {
        if let Some(cached) = crate::theme::find_art_file(art_dir, &hash) {
            let req = crate::models::TagEditRequest {
                track_id: track.id,
                title: track.title.clone(),
                artist: track.artist.clone(),
                album: track.album.clone(),
                album_artist: track.album_artist.clone(),
                genre: track.genre.clone(),
                year: track.year,
                track_no: track.track_no,
                cover_image_path: Some(cached.to_string_lossy().to_string()),
            };
            let _ = crate::tagger::edit_track_tags(db, art_dir, &req);
        }
    }

    let _ = db.set_track_official_art(track.id, &hash, "official")?;
    Ok(hash)
}

/// Multi-provider concurrent fetch + best-match verification + override persistence.
/// Returns `Ok(Some((hash, provider, score, dims)))` on verified official cover match.
pub fn fetch_online_artwork_detailed(
    db: &Database,
    art_dir: &Path,
    track: &Track,
    embed_into_file: bool,
) -> Result<Option<(String, String, i64, String)>, String> {
    let core_title = extract_core_title(&track.title, &track.path, &track.artist);
    let (parsed_artist, _) = split_artist_title(&track.artist, &track.title);
    let clean_artist = if is_label_artist(&parsed_artist) {
        String::new()
    } else {
        parsed_artist
    };

    let mut all_cands: Vec<CoverCandidate> = if !clean_artist.is_empty() {
        let q_full = format!("{clean_artist} {core_title}");
        let pass1 = search_official_covers_multi(&q_full, &core_title, &clean_artist, &track.album, track.duration_ms, 10);
        let strong_pass1 = pass1.first().map(|c| c.score >= 55).unwrap_or(false);
        if strong_pass1 {
            pass1
        } else {
            // Pass 2: ALWAYS query pure core_title across all 5 providers!
            let mut merged = pass1;
            let pass2 = search_official_covers_multi(&core_title, &core_title, &clean_artist, &track.album, track.duration_ms, 10);
            for c in pass2 {
                if !merged.iter().any(|m| m.full_url == c.full_url) {
                    merged.push(c);
                }
            }
            merged.sort_by(|a, b| b.score.cmp(&a.score));
            merged
        }
    } else {
        search_official_covers_multi(&core_title, &core_title, "", &track.album, track.duration_ms, 10)
    };

    if all_cands.is_empty() {
        let _ = db.mark_track_art_checked(track.id, if track.art_hash.is_none() { "missing" } else { "embedded_poor" });
        COVER_LOGS.push(CoverFetchLogEntry {
            track_id: track.id,
            title: track.title.clone(),
            status: "miss".into(),
            provider: "none".into(),
            score: 0,
            dimensions: "-".into(),
            error: Some(format!("0 candidates for '{core_title}' across 5 providers")),
            at_ms: now_ms(),
        });
        return Ok(None);
    }

    all_cands.truncate(6);
    let client = build_client(10)?;
    let mut last_err = String::new();

    for cand in all_cands {
        // Reject terrible mismatched scores (< 15) rather than overwriting with a wrong song cover
        if cand.score < 15 && track.art_hash.is_some() {
            continue;
        }
        let Ok(resp) = client.get(&cand.full_url).send() else {
            last_err = format!("{} download timeout", cand.source);
            continue;
        };
        if !resp.status().is_success() {
            last_err = format!("{} HTTP {}", cand.source, resp.status());
            continue;
        }
        let Ok(bytes) = resp.bytes() else {
            last_err = format!("{} read body failed", cand.source);
            continue;
        };
        let (jpg, w, h) = match verify_official_image_bytes(&bytes) {
            Ok(v) => v,
            Err(why) => {
                last_err = format!("{} rejected: {why}", cand.source);
                continue;
            }
        };
        let hash = persist_official_bytes(art_dir, track.id, &jpg)?;
        if embed_into_file {
            if let Some(cached) = crate::theme::find_art_file(art_dir, &hash) {
                let req = crate::models::TagEditRequest {
                    track_id: track.id,
                    title: track.title.clone(),
                    artist: track.artist.clone(),
                    album: track.album.clone(),
                    album_artist: track.album_artist.clone(),
                    genre: track.genre.clone(),
                    year: track.year,
                    track_no: track.track_no,
                    cover_image_path: Some(cached.to_string_lossy().to_string()),
                };
                let _ = crate::tagger::edit_track_tags(db, art_dir, &req);
            }
        }
        let _ = db.set_track_official_art(track.id, &hash, "official")?;
        let dims = format!("{w}x{h}");
        COVER_LOGS.push(CoverFetchLogEntry {
            track_id: track.id,
            title: track.title.clone(),
            status: "ok".into(),
            provider: cand.source.clone(),
            score: cand.score,
            dimensions: dims.clone(),
            error: None,
            at_ms: now_ms(),
        });
        return Ok(Some((hash, cand.source, cand.score, dims)));
    }

    let _ = db.mark_track_art_checked(track.id, if track.art_hash.is_none() { "missing" } else { "embedded_poor" });
    COVER_LOGS.push(CoverFetchLogEntry {
        track_id: track.id,
        title: track.title.clone(),
        status: "rejected".into(),
        provider: "none".into(),
        score: 0,
        dimensions: "-".into(),
        error: Some(if last_err.is_empty() { "No candidate passed quality check".into() } else { last_err }),
        at_ms: now_ms(),
    });
    Ok(None)
}

// ---- Zero-Click Background Auto-Cover Worker ----

pub struct AutoCoverWorker {
    queue: Arc<(Mutex<VecDeque<i64>>, Condvar)>,
    enabled: Arc<AtomicBool>,
    upgrade_poor: Arc<AtomicBool>,
    embed_in_file: Arc<AtomicBool>,
}

impl AutoCoverWorker {
    pub fn start(app: AppHandle, db: Arc<Database>, art_dir: PathBuf) -> Self {
        let queue = Arc::new((Mutex::new(VecDeque::<i64>::new()), Condvar::new()));
        let enabled = Arc::new(AtomicBool::new(true));
        let upgrade_poor = Arc::new(AtomicBool::new(true));
        let embed_in_file = Arc::new(AtomicBool::new(false));

        let q_clone = Arc::clone(&queue);
        let en_clone = Arc::clone(&enabled);
        let up_clone = Arc::clone(&upgrade_poor);
        let em_clone = Arc::clone(&embed_in_file);

        thread::Builder::new()
            .name("pixelplayer-autocover".into())
            .spawn(move || {
                let mut total_batch = 0usize;
                let mut done_batch = 0usize;
                let mut updated_batch = 0usize;

                loop {
                    let next_id = {
                        let (lock, cvar) = &*q_clone;
                        let mut q = lock.lock();
                        while q.is_empty() || !en_clone.load(Ordering::Relaxed) {
                            if total_batch > 0 {
                                let _ = app.emit("cover-batch-progress", serde_json::json!({
                                    "done": done_batch,
                                    "total": total_batch,
                                    "updated": updated_batch,
                                    "skipped": done_batch.saturating_sub(updated_batch),
                                    "title": "",
                                    "finished": true,
                                }));
                                total_batch = 0;
                                done_batch = 0;
                                updated_batch = 0;
                            }
                            cvar.wait(&mut q);
                        }
                        let id = q.pop_front();
                        let remaining = q.len();
                        if total_batch == 0 {
                            total_batch = remaining + 1;
                        } else if done_batch + remaining + 1 > total_batch {
                            total_batch = done_batch + remaining + 1;
                        }
                        id
                    };

                    let Some(track_id) = next_id else { continue };
                    let Ok(Some(track)) = db.get_track(track_id) else {
                        done_batch += 1;
                        continue;
                    };
                    if !track_needs_auto_cover(&art_dir, &track, up_clone.load(Ordering::Relaxed)) {
                        done_batch += 1;
                        continue;
                    }

                    let _ = app.emit("cover-batch-progress", serde_json::json!({
                        "done": done_batch + 1,
                        "total": total_batch.max(done_batch + 1),
                        "updated": updated_batch,
                        "skipped": done_batch.saturating_sub(updated_batch),
                        "title": track.title,
                        "finished": false,
                    }));

                    let embed = em_clone.load(Ordering::Relaxed);
                    if let Ok(Some((_hash, provider, _score, _dims))) =
                        fetch_online_artwork_detailed(&db, &art_dir, &track, embed)
                    {
                        updated_batch += 1;
                        if let Ok(Some(fresh)) = db.get_track(track_id) {
                            let _ = app.emit("track-artwork-updated", serde_json::json!({
                                "trackId": fresh.id,
                                "artHash": fresh.art_hash,
                                "artVersion": fresh.art_version,
                                "artSource": fresh.art_source,
                                "provider": provider,
                            }));
                            let _ = app.emit("track-updated", &fresh);
                        }
                    }

                    done_batch += 1;
                    // Polite throttle so background sweep never triggers HTTP 429 or lags audio
                    thread::sleep(Duration::from_millis(320));
                }
            })
            .expect("spawn autocover worker");

        Self {
            queue,
            enabled,
            upgrade_poor,
            embed_in_file,
        }
    }

    pub fn set_config(&self, enabled: bool, upgrade_poor: bool, embed_in_file: bool) {
        self.enabled.store(enabled, Ordering::Relaxed);
        self.upgrade_poor.store(upgrade_poor, Ordering::Relaxed);
        self.embed_in_file.store(embed_in_file, Ordering::Relaxed);
        if enabled {
            self.queue.1.notify_all();
        }
    }

    pub fn is_enabled(&self) -> bool {
        self.enabled.load(Ordering::Relaxed)
    }

    pub fn upgrade_poor_enabled(&self) -> bool {
        self.upgrade_poor.load(Ordering::Relaxed)
    }

    /// Jump this track straight to the front of the queue (used on Play!).
    pub fn enqueue_priority(&self, track_id: i64) {
        if !self.enabled.load(Ordering::Relaxed) {
            return;
        }
        let (lock, cvar) = &*self.queue;
        let mut q = lock.lock();
        q.retain(|&id| id != track_id);
        q.push_front(track_id);
        cvar.notify_one();
    }

    /// Append newly added or startup-sweep track IDs without duplicating queued items.
    pub fn enqueue_batch(&self, ids: &[i64]) {
        if ids.is_empty() || !self.enabled.load(Ordering::Relaxed) {
            return;
        }
        let (lock, cvar) = &*self.queue;
        let mut q = lock.lock();
        for &id in ids {
            if !q.contains(&id) {
                q.push_back(id);
            }
        }
        cvar.notify_all();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cleans_saregama_music_video_and_flags_upgrade() {
        let core = extract_core_title("Aura 10/10 - Music Video", "C:\\Music\\Aura.mp3", "Saregama Tamil");
        assert_eq!(core, "Aura 10/10");
        assert!(is_label_artist("Saregama Tamil"));
        assert!(is_label_artist("Think Music India"));
        assert!(is_label_artist("Sony Music South"));
        assert!(is_label_artist("T-Series Tamil"));
        assert!(!is_label_artist("Anirudh Ravichander"));
        assert!(has_youtube_rip_indicators("Aura 10/10 - Music Video", "Saregama Tamil", "C:\\Music\\Aura.mp3"));
        assert!(has_youtube_rip_indicators("Snowman", "Saregama Tamil", "C:\\Music\\Snowman.mp3"));
        assert!(has_youtube_rip_indicators("Track (Official Audio)", "Indie Artist", "C:\\Music\\Track.mp3"));
        assert!(!has_youtube_rip_indicators("Snowman", "Sia", "C:\\Music\\Snowman.mp3"));
        assert!(title_similarity_score("Aura 10/10", "Aura 10/10 (From \"Movie\")") >= 45);
    }

    #[test]
    fn consensus_scorer_picks_right_duration_and_title_over_wrong_remix() {
        let exact = CoverCandidate {
            title: "Aura 10/10".into(),
            artist: "Anirudh Ravichander".into(),
            album: "Single".into(),
            source: "iTunes IN".into(),
            preview_url: "".into(),
            full_url: "https://example.com/1.jpg".into(),
            duration_ms: 198_000,
            score: 0,
        };
        let wrong_dur = CoverCandidate {
            title: "Aura 10/10 (Extended 8D Remix)".into(),
            artist: "Random DJ".into(),
            album: "Remixes".into(),
            source: "Deezer".into(),
            preview_url: "".into(),
            full_url: "https://example.com/2.jpg".into(),
            duration_ms: 310_000,
            score: 0,
        };
        let unrelated = CoverCandidate {
            title: "Totally Different Track".into(),
            artist: "Other".into(),
            album: "Other".into(),
            source: "Saavn".into(),
            preview_url: "".into(),
            full_url: "https://example.com/3.jpg".into(),
            duration_ms: 198_000,
            score: 0,
        };
        let s_exact = score_cover_candidate(&exact, "Aura 10/10", "Anirudh Ravichander", "", 197_000);
        let s_wrong = score_cover_candidate(&wrong_dur, "Aura 10/10", "Anirudh Ravichander", "", 197_000);
        let s_unrel = score_cover_candidate(&unrelated, "Aura 10/10", "Anirudh Ravichander", "", 197_000);
        assert!(s_exact > s_wrong, "exact {s_exact} must beat wrong duration {s_wrong}");
        assert!(s_exact > s_unrel, "exact {s_exact} must beat unrelated {s_unrel}");
    }

    #[test]
    fn image_verifier_rejects_non_square_and_low_res() {
        // 640x360 non-square 16:9 PNG
        let wide = image::RgbImage::new(640, 360);
        let mut wide_buf = Cursor::new(Vec::new());
        wide.write_to(&mut wide_buf, ImageFormat::Png).unwrap();
        assert!(verify_official_image_bytes(&wide_buf.into_inner()).is_err());

        // 200x200 low-res square PNG
        let tiny = image::RgbImage::new(200, 200);
        let mut tiny_buf = Cursor::new(Vec::new());
        tiny.write_to(&mut tiny_buf, ImageFormat::Png).unwrap();
        assert!(verify_official_image_bytes(&tiny_buf.into_inner()).is_err());

        // 600x600 valid square PNG
        let good = image::RgbImage::new(600, 600);
        let mut good_buf = Cursor::new(Vec::new());
        good.write_to(&mut good_buf, ImageFormat::Png).unwrap();
        let ok = verify_official_image_bytes(&good_buf.into_inner()).unwrap();
        assert_eq!((ok.1, ok.2), (600, 600));
    }
}
