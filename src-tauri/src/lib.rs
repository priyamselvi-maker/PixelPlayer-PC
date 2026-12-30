mod artwork;
mod audio;
mod autoeq;
mod backup;
mod chapters;
mod crash;
mod cue;
mod db;
mod discord_rpc;
mod dsp;
mod integrations;
mod loudness;
mod lyrics;
mod models;
mod persistence;
mod playlist_io;
mod scanner;
mod smtc;
mod sola;
mod stats;
mod tagger;
mod theme;
mod updater;
mod vault;
mod watcher;
mod waveform;

use audio::AudioEngine;
use autoeq::AutoEqProfile;
use chapters::ChapterItem;
use cue::CueSheet;
use db::Database;
use dsp::{builtin_presets, compute_response_curve, parse_autoeq_text, BuiltinPreset, EqSettings, ParametricFilter};
use lyrics::{has_sidecar_lrc as lyrics_has_sidecar_lrc, sidecar_lrc_path};
use models::{
    AudioBookmark, AudioDiagnostics, BackupImportReport, BackupSections, BulkTagEditRequest,
    DbStats, DeviceCapabilities, EqAssignment, FolderEntry, LyricLine, LyricsResult,
    LyricsSearchCandidate, PlaybackSnapshot, PlaylistSummary, ReleaseCheckResult, ScanResult,
    SmtcControlEvent, TagEditRequest, ThemePair, Track, TrackEndedEvent, TrackTransitionEntry,
    UserEqPreset,
};
use parking_lot::Mutex;
use smtc::SmtcBridge;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::http::{header, Response, StatusCode};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State, WindowEvent};
use theme::{find_art_file, ThemeEngine};
use watcher::LibraryWatcher;

struct AppState {
    db: Arc<Database>,
    audio: Arc<AudioEngine>,
    themes: Arc<ThemeEngine>,
    cover_worker: Arc<artwork::AutoCoverWorker>,
    vault: Arc<vault::SecretVault>,
    smtc: Mutex<SmtcBridge>,
    discord: Arc<discord_rpc::DiscordRpc>,
    watcher: LibraryWatcher,
    art_dir: PathBuf,
    data_dir: PathBuf,
    shuffle: Mutex<bool>,
    repeat_mode: Mutex<String>,
    replay_gain_mode: Mutex<String>,
    close_to_tray: AtomicBool,
}

fn compute_rg_db(track: &Track, mode: &str) -> f64 {
    match mode {
        "track" => track.replay_gain_track.unwrap_or(0.0),
        "album" => track.replay_gain_album.or(track.replay_gain_track).unwrap_or(0.0),
        _ => 0.0,
    }
}

fn build_snapshot(state: &AppState) -> PlaybackSnapshot {
    let a = &state.audio.state;
    PlaybackSnapshot {
        track_id: *a.track_id.lock(),
        is_playing: a.is_playing.load(Ordering::Relaxed),
        position_ms: a.position_ms.load(Ordering::Relaxed),
        duration_ms: a.duration_ms.load(Ordering::Relaxed),
        playback_epoch: a.playback_epoch.load(Ordering::Acquire),
        seek_epoch: a.seek_epoch.load(Ordering::Acquire),
        volume: a.volume(),
        is_muted: a.muted.load(Ordering::Relaxed),
        shuffle: *state.shuffle.lock(),
        repeat_mode: state.repeat_mode.lock().clone(),
        error: a.error.lock().clone(),
    }
}

fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

fn toggle_widget_window(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("widget") {
        let visible = w.is_visible().unwrap_or(false);
        if visible {
            let _ = w.hide();
        } else {
            let _ = w.show();
            let _ = w.set_focus();
        }
    }
}

// ---- Window & Tray ----

#[tauri::command]
fn set_close_to_tray(enabled: bool, state: State<'_, AppState>) {
    state.close_to_tray.store(enabled, Ordering::Relaxed);
}

#[tauri::command]
fn toggle_widget(app: AppHandle) {
    toggle_widget_window(&app);
}

#[tauri::command]
fn show_main_window(app: AppHandle) {
    show_main(&app);
}

#[tauri::command]
fn reveal_in_explorer(path: String) -> Result<(), String> {
    let p = PathBuf::from(&path);
    if !p.exists() {
        return Err("File not found on disk".into());
    }
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .arg(format!("/select,{}", p.display()))
            .spawn()
            .map_err(|e| format!("Failed to open Explorer: {e}"))?;
        return Ok(());
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = p;
        Err("Only supported on Windows".into())
    }
}

#[tauri::command]
fn get_crash_reports(state: State<'_, AppState>) -> Vec<crash::CrashReport> {
    crash::list_reports(&state.data_dir)
}

#[tauri::command]
fn clear_crash_reports(state: State<'_, AppState>) -> Result<usize, String> {
    crash::clear_reports(&state.data_dir)
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct RepoContributor {
    login: String,
    avatar_url: String,
    html_url: String,
    contributions: u32,
}

static CONTRIBUTORS_CACHE: Mutex<Option<Vec<RepoContributor>>> = Mutex::new(None);

#[tauri::command]
async fn get_repo_contributors() -> Result<Vec<RepoContributor>, String> {
    if let Some(cached) = CONTRIBUTORS_CACHE.lock().clone() {
        return Ok(cached);
    }
    let result = tauri::async_runtime::spawn_blocking(|| -> Result<Vec<RepoContributor>, String> {
        let client = reqwest::blocking::Client::builder()
            .user_agent("PixelPlayer-PC/1.2.0 (https://github.com/priyamselvi-maker/PixelPlayer-PC)")
            .timeout(Duration::from_secs(8))
            .build()
            .map_err(|e| format!("HTTP client error: {e}"))?;
        let resp = client
            .get("https://api.github.com/repos/priyamselvi-maker/PixelPlayer-PC/contributors?per_page=12")
            .header("Accept", "application/vnd.github+json")
            .send()
            .map_err(|e| format!("Offline: {e}"))?;
        if !resp.status().is_success() {
            return Err(format!("GitHub HTTP {}", resp.status().as_u16()));
        }
        let body: serde_json::Value = resp.json().map_err(|e| format!("Parse error: {e}"))?;
        let mut out = Vec::new();
        if let Some(arr) = body.as_array() {
            for item in arr.iter().take(12) {
                let Some(login) = item.get("login").and_then(|v| v.as_str()) else { continue };
                let avatar_url = item.get("avatar_url").and_then(|v| v.as_str()).unwrap_or("").to_string();
                let html_url = item.get("html_url").and_then(|v| v.as_str()).unwrap_or("").to_string();
                let contributions = item.get("contributions").and_then(|v| v.as_u64()).unwrap_or(0) as u32;
                out.push(RepoContributor {
                    login: login.to_string(),
                    avatar_url,
                    html_url,
                    contributions,
                });
            }
        }
        Ok(out)
    })
    .await
    .map_err(|e| format!("Join error: {e}"))??;
    if !result.is_empty() {
        *CONTRIBUTORS_CACHE.lock() = Some(result.clone());
    }
    Ok(result)
}

// ---- Profile Avatar (Fixes Local Listener Profile bug!) ----

#[tauri::command]
fn save_profile_avatar(image_path: String, state: State<'_, AppState>) -> Result<String, String> {
    let raw = std::fs::read(&image_path).map_err(|e| format!("Read avatar failed: {e}"))?;
    let img = image::load_from_memory(&raw).map_err(|e| format!("Invalid image: {e}"))?;
    let (w, h) = (img.width(), img.height());
    let side = w.min(h);
    let sq = img.crop_imm((w - side) / 2, (h - side) / 2, side, side);
    let resized = sq.resize_exact(256, 256, image::imageops::FilterType::Triangle);
    let dest = state.data_dir.join("profile_avatar.jpg");
    let mut out = std::io::Cursor::new(Vec::new());
    resized
        .write_to(&mut out, image::ImageFormat::Jpeg)
        .map_err(|e| format!("Encode avatar failed: {e}"))?;
    std::fs::write(&dest, out.into_inner()).map_err(|e| format!("Write avatar failed: {e}"))?;
    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    Ok(format!("http://pxart.localhost/profile_avatar?v={ts}"))
}

#[tauri::command]
fn clear_profile_avatar(state: State<'_, AppState>) -> Result<(), String> {
    let dest = state.data_dir.join("profile_avatar.jpg");
    if dest.exists() {
        let _ = std::fs::remove_file(&dest);
    }
    Ok(())
}

#[tauri::command]
fn has_profile_avatar(state: State<'_, AppState>) -> bool {
    state.data_dir.join("profile_avatar.jpg").is_file()
}

// ---- Listening Stats, Recaps, AI, Radio, Servers, Scrobbling & Discord RPC ----

#[tauri::command]
fn get_listening_stats(range: String, state: State<'_, AppState>) -> Result<stats::ListeningStats, String> {
    stats::compute_listening_stats(&state.db, &range)
}

#[tauri::command]
fn create_recap_mix(name: String, range: String, state: State<'_, AppState>) -> Result<i64, String> {
    let st = stats::compute_listening_stats(&state.db, &range)?;
    let ids: Vec<i64> = st.top_tracks.into_iter().filter_map(|t| t.id).collect();
    if ids.is_empty() {
        return Err("No listening history yet for this period".into());
    }
    let pid = state.db.create_playlist(&name, &format!("Auto Recap Mix · {}", st.range_label), &ids)?;
    Ok(pid)
}

#[tauri::command]
async fn call_ai(mut req: integrations::AiRequest, state: State<'_, AppState>) -> Result<String, String> {
    if req.api_key.trim().is_empty() || req.api_key.trim().starts_with("••••") {
        if let Some(k) = state.vault.get_secret(&format!("ai:{}", req.provider)) {
            req.api_key = k;
        }
    }
    tokio::task::spawn_blocking(move || integrations::call_ai_provider(&req))
        .await
        .map_err(|e| format!("ai join: {e}"))?
}

#[tauri::command]
async fn search_radio_stations(
    query: String,
    tag: String,
    country: String,
) -> Result<Vec<integrations::RadioStation>, String> {
    tokio::task::spawn_blocking(move || integrations::search_radio_stations(&query, &tag, &country, 30))
        .await
        .map_err(|e| format!("radio join: {e}"))?
}

#[tauri::command]
fn list_radio_favorites(state: State<'_, AppState>) -> Result<Vec<integrations::RadioStation>, String> {
    state.db.list_radio_favorites()
}

#[tauri::command]
fn toggle_radio_favorite(
    station: integrations::RadioStation,
    state: State<'_, AppState>,
) -> Result<bool, String> {
    state.db.toggle_radio_favorite(&station)
}

#[tauri::command]
async fn listenbrainz_validate(token: String, state: State<'_, AppState>) -> Result<String, String> {
    let real_tok = if token.trim().is_empty() || token.trim().starts_with("••••") {
        state.vault.get_secret("listenbrainz:token").unwrap_or_default()
    } else {
        token
    };
    tokio::task::spawn_blocking(move || integrations::listenbrainz_validate(&real_tok))
        .await
        .map_err(|e| format!("lb join: {e}"))?
}

#[tauri::command]
async fn listenbrainz_scrobble(
    token: String,
    artist: String,
    title: String,
    album: String,
    state: State<'_, AppState>,
) -> Result<String, String> {
    let real_tok = if token.trim().is_empty() || token.trim().starts_with("••••") {
        state.vault.get_secret("listenbrainz:token").unwrap_or_default()
    } else {
        token
    };
    if real_tok.trim().is_empty() {
        return Err("No ListenBrainz token configured in vault".into());
    }
    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64;
    let db = Arc::clone(&state.db);
    tokio::task::spawn_blocking(move || {
        match integrations::listenbrainz_scrobble(&real_tok, &artist, &title, &album, ts) {
            Ok(()) => Ok("Scrobbled".to_string()),
            Err(e) => {
                let _ = db.enqueue_scrobble(&artist, &title, &album, ts);
                Ok(format!("Queued offline ({e})"))
            }
        }
    })
    .await
    .map_err(|e| format!("scrobble join: {e}"))?
}

#[tauri::command]
async fn flush_scrobble_queue(token: String, state: State<'_, AppState>) -> Result<usize, String> {
    let real_tok = if token.trim().is_empty() || token.trim().starts_with("••••") {
        state.vault.get_secret("listenbrainz:token").unwrap_or_default()
    } else {
        token
    };
    let db = Arc::clone(&state.db);
    tokio::task::spawn_blocking(move || {
        let items = db.list_queued_scrobbles()?;
        let mut sent = 0usize;
        for (id, artist, title, album, ts) in items {
            if integrations::listenbrainz_scrobble(&real_tok, &artist, &title, &album, ts).is_ok() {
                let _ = db.delete_queued_scrobble(id);
                sent += 1;
            }
        }
        Ok(sent)
    })
    .await
    .map_err(|e| format!("flush scrobble join: {e}"))?
}

#[tauri::command]
async fn subsonic_ping(server_url: String, username: String, password: String, state: State<'_, AppState>) -> Result<String, String> {
    let real_pw = if password.trim().is_empty() || password.trim().starts_with("••••") {
        state.vault.get_secret("subsonic:password").unwrap_or_default()
    } else {
        password
    };
    tokio::task::spawn_blocking(move || integrations::subsonic_ping(&server_url, &username, &real_pw))
        .await
        .map_err(|e| format!("subsonic join: {e}"))?
}

#[tauri::command]
async fn subsonic_search(
    server_url: String,
    username: String,
    password: String,
    query: String,
    transcode_format: String,
    max_bitrate: u32,
    state: State<'_, AppState>,
) -> Result<Vec<integrations::ServerTrackItem>, String> {
    let real_pw = if password.trim().is_empty() || password.trim().starts_with("••••") {
        state.vault.get_secret("subsonic:password").unwrap_or_default()
    } else {
        password
    };
    tokio::task::spawn_blocking(move || {
        integrations::subsonic_search_tracks(&server_url, &username, &real_pw, &query, &transcode_format, max_bitrate)
    })
    .await
    .map_err(|e| format!("subsonic search join: {e}"))?
}

#[tauri::command]
async fn jellyfin_ping(server_url: String, api_key: String, state: State<'_, AppState>) -> Result<String, String> {
    let real_key = if api_key.trim().is_empty() || api_key.trim().starts_with("••••") {
        state.vault.get_secret("jellyfin:api_key").unwrap_or_default()
    } else {
        api_key
    };
    tokio::task::spawn_blocking(move || integrations::jellyfin_ping(&server_url, &real_key))
        .await
        .map_err(|e| format!("jellyfin join: {e}"))?
}

#[tauri::command]
async fn musicbrainz_lookup(artist: String, title: String) -> Result<Vec<integrations::MusicBrainzMatch>, String> {
    tokio::task::spawn_blocking(move || integrations::musicbrainz_lookup(&artist, &title))
        .await
        .map_err(|e| format!("mb join: {e}"))?
}

#[tauri::command]
async fn download_cloud_track(url: String, dest_path: String) -> Result<u64, String> {
    tokio::task::spawn_blocking(move || integrations::download_remote_file(&url, Path::new(&dest_path)))
        .await
        .map_err(|e| format!("dl join: {e}"))?
}

#[tauri::command]
fn set_discord_rpc_enabled(enabled: bool, state: State<'_, AppState>) {
    state.discord.set_enabled(enabled);
    if enabled {
        if let Some(tid) = *state.audio.state.track_id.lock() {
            if let Ok(Some(tr)) = state.db.get_track(tid) {
                let playing = state.audio.state.is_playing.load(Ordering::Relaxed);
                state.discord.update_activity(&tr.title, &tr.artist, &tr.album, playing);
            }
        }
    }
}

// ---- Library, Tags & Folders ----

#[tauri::command]
fn set_songs_hidden(ids: Vec<i64>, hidden: bool, state: State<'_, AppState>) -> Result<(), String> {
    state.db.set_songs_hidden(&ids, hidden)
}

#[tauri::command]
async fn bulk_edit_tags(
    req: BulkTagEditRequest,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<usize, String> {
    let db = Arc::clone(&state.db);
    let count = tokio::task::spawn_blocking(move || tagger::bulk_edit_tags(&db, &req))
        .await
        .map_err(|e| format!("bulk tag join: {e}"))??;
    let _ = app.emit("library-updated", ScanResult { added: 0, updated: count, removed: 0, total: 0, errors: 0 });
    Ok(count)
}

#[tauri::command]
fn reorder_playlists(ordered_ids: Vec<i64>, state: State<'_, AppState>) -> Result<(), String> {
    state.db.reorder_playlists(&ordered_ids)
}

#[tauri::command]
fn merge_playlists(source_ids: Vec<i64>, new_name: String, state: State<'_, AppState>) -> Result<i64, String> {
    state.db.merge_playlists(&source_ids, &new_name)
}

#[tauri::command]
fn get_track_chapters(track_id: i64, state: State<'_, AppState>) -> Result<Vec<ChapterItem>, String> {
    let Some(track) = state.db.get_track(track_id)? else {
        return Ok(Vec::new());
    };
    Ok(chapters::read_chapters(Path::new(&track.path)))
}

#[tauri::command]
async fn scan_cue_sheets(state: State<'_, AppState>) -> Result<Vec<CueSheet>, String> {
    let folders: Vec<String> = state
        .db
        .list_folders()?
        .into_iter()
        .filter(|f| f.enabled && f.mode == "include")
        .map(|f| f.path)
        .collect();
    tokio::task::spawn_blocking(move || cue::scan_cue_sheets_in_dirs(&folders))
        .await
        .map_err(|e| format!("cue scan join: {e}"))
}

#[tauri::command]
fn play_external_file(path: String, state: State<'_, AppState>, app: AppHandle) -> Result<PlaybackSnapshot, String> {
    let p = PathBuf::from(&path);
    if !p.is_file() {
        return Err("External audio file not found".into());
    }
    state.audio.load_and_play(-1, p, 0, 0.0);
    let snap = build_snapshot(&state);
    let _ = app.emit("playback-state", &snap);
    Ok(snap)
}

#[tauri::command]
fn get_core_title(track_id: i64, state: State<'_, AppState>) -> Result<String, String> {
    let Some(t) = state.db.get_track(track_id)? else {
        return Ok(String::new());
    };
    Ok(lyrics::extract_core_title(&t.title, &t.path, &t.artist))
}

#[tauri::command]
fn update_lyrics_offset(track_id: i64, offset_ms: i64, state: State<'_, AppState>) -> Result<LyricsResult, String> {
    let clamped = offset_ms.clamp(-30_000, 30_000);
    if let Some(existing) = state.db.get_cached_lyrics(track_id)? {
        state.db.save_lyrics_cache(
            track_id,
            &existing.source,
            &existing.raw_lrc,
            existing.plain_text.as_deref(),
            clamped,
        )?;
        Ok(LyricsResult {
            offset_ms: clamped,
            ..existing
        })
    } else {
        Err("No lyrics loaded for this track yet.".into())
    }
}

#[tauri::command]
fn reset_track_lyrics(track_id: i64, state: State<'_, AppState>) -> Result<(), String> {
    state.db.save_lyrics_cache(track_id, "none", "", None, 0)
}

#[tauri::command]
fn validate_lrc_content(content: String) -> Result<usize, String> {
    lyrics::validate_lrc_import(&content)
}

#[tauri::command]
async fn search_official_covers(
    query: String,
    artist_hint: String,
    duration_ms: u64,
) -> Result<Vec<artwork::CoverCandidate>, String> {
    tokio::task::spawn_blocking(move || artwork::search_official_covers(&query, &artist_hint, duration_ms))
        .await
        .map_err(|e| format!("cover search join: {e}"))?
}

#[tauri::command]
async fn apply_official_cover(
    track_id: i64,
    url: String,
    embed_into_file: bool,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<String, String> {
    let track = state.db.get_track(track_id)?.ok_or_else(|| "Track not found".to_string())?;
    let db = Arc::clone(&state.db);
    let art_dir = state.art_dir.clone();
    let hash = tokio::task::spawn_blocking(move || artwork::apply_cover_from_url(&db, &art_dir, &track, &url, embed_into_file))
        .await
        .map_err(|e| format!("cover apply join: {e}"))??;
    let _ = state.db.bump_track_art_version(track_id);
    if let Ok(Some(updated)) = state.db.get_track(track_id) {
        if *state.audio.state.track_id.lock() == Some(track_id) {
            state.smtc.lock().set_metadata(&updated, &state.art_dir);
        }
        let _ = app.emit("track-artwork-updated", serde_json::json!({
            "trackId": updated.id,
            "artHash": updated.art_hash,
            "artVersion": updated.art_version,
        }));
        let _ = app.emit("track-updated", &updated);
    }
    Ok(hash)
}

#[tauri::command]
async fn fetch_all_missing_covers(
    upgrade_poor: bool,
    force_all: Option<bool>,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<usize, String> {
    let db = Arc::clone(&state.db);
    let art_dir = state.art_dir.clone();
    let handle = app.clone();
    let force = force_all.unwrap_or(false);
    tokio::task::spawn_blocking(move || {
        let tracks = db.list_tracks()?;
        let targets: Vec<Track> = tracks
            .into_iter()
            .filter(|t| force || artwork::track_needs_auto_cover(&art_dir, t, upgrade_poor))
            .collect();
        let total = targets.len();
        let mut updated = 0usize;
        for (idx, tr) in targets.into_iter().enumerate() {
            let _ = handle.emit("cover-batch-progress", serde_json::json!({
                "done": idx + 1,
                "total": total,
                "updated": updated,
                "skipped": (idx + 1).saturating_sub(updated),
                "title": tr.title,
                "finished": false,
            }));
            if let Ok(Some((_hash, provider, _score, _dims))) =
                artwork::fetch_online_artwork_detailed(&db, &art_dir, &tr, false)
            {
                updated += 1;
                if let Ok(Some(fresh)) = db.get_track(tr.id) {
                    let _ = handle.emit("track-artwork-updated", serde_json::json!({
                        "trackId": fresh.id,
                        "artHash": fresh.art_hash,
                        "artVersion": fresh.art_version,
                        "artSource": fresh.art_source,
                        "provider": provider,
                    }));
                    let _ = handle.emit("track-updated", &fresh);
                }
            }
            std::thread::sleep(Duration::from_millis(260));
        }
        let _ = handle.emit("cover-batch-progress", serde_json::json!({
            "done": total,
            "total": total,
            "updated": updated,
            "skipped": total.saturating_sub(updated),
            "title": "",
            "finished": true,
        }));
        Ok::<usize, String>(updated)
    })
    .await
    .map_err(|e| format!("batch cover join: {e}"))?
}

#[tauri::command]
async fn fetch_track_artwork(
    track_id: i64,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<Option<String>, String> {
    let Some(track) = state.db.get_track(track_id)? else {
        return Ok(None);
    };
    let db = Arc::clone(&state.db);
    let art_dir = state.art_dir.clone();
    let res = tokio::task::spawn_blocking(move || artwork::fetch_online_artwork_detailed(&db, &art_dir, &track, false))
        .await
        .map_err(|e| format!("art fetch join: {e}"))??;
    if let Some((hash, provider, _score, _dims)) = res {
        if let Ok(Some(updated)) = state.db.get_track(track_id) {
            if *state.audio.state.track_id.lock() == Some(track_id) {
                state.smtc.lock().set_metadata(&updated, &state.art_dir);
            }
            let _ = app.emit("track-artwork-updated", serde_json::json!({
                "trackId": updated.id,
                "artHash": updated.art_hash,
                "artVersion": updated.art_version,
                "artSource": updated.art_source,
                "provider": provider,
            }));
            let _ = app.emit("track-updated", &updated);
        }
        return Ok(Some(hash));
    }
    Ok(None)
}

#[tauri::command]
async fn reprocess_art_letterboxes(state: State<'_, AppState>) -> Result<usize, String> {
    let art_dir = state.art_dir.clone();
    tokio::task::spawn_blocking(move || artwork::reprocess_cached_art_dir(&art_dir))
        .await
        .map_err(|e| format!("reprocess art join: {e}"))
}

#[tauri::command]
fn set_auto_cover_config(
    enabled: bool,
    upgrade_poor: bool,
    embed_in_file: bool,
    state: State<'_, AppState>,
) {
    state.cover_worker.set_config(enabled, upgrade_poor, embed_in_file);
}

#[tauri::command]
fn get_cover_fetch_logs() -> Vec<models::CoverFetchLogEntry> {
    artwork::get_cover_logs()
}

#[tauri::command]
fn clear_cover_fetch_logs() {
    artwork::clear_cover_logs();
}

#[tauri::command]
fn set_auto_crop_art(enabled: bool) {
    artwork::set_auto_crop_enabled(enabled);
}

#[tauri::command]
async fn get_track_waveform(track_id: i64, state: State<'_, AppState>) -> Result<Vec<f32>, String> {
    if let Ok(Some(cached)) = state.db.get_waveform(track_id) {
        return Ok(cached);
    }
    let Some(track) = state.db.get_track(track_id)? else {
        return Ok(Vec::new());
    };
    let db = Arc::clone(&state.db);
    let path = PathBuf::from(&track.path);
    tokio::task::spawn_blocking(move || {
        let peaks = waveform::compute_waveform(&path)?;
        let _ = db.save_waveform(track_id, &peaks);
        Ok(peaks)
    })
    .await
    .map_err(|e| format!("waveform join: {e}"))?
}

#[tauri::command]
async fn scan_library_loudness(state: State<'_, AppState>, app: AppHandle) -> Result<usize, String> {
    let db = Arc::clone(&state.db);
    let updated = tokio::task::spawn_blocking(move || {
        let tracks = db.list_tracks()?;
        let mut count = 0usize;
        for t in tracks {
            if t.replay_gain_track.is_some() {
                continue;
            }
            if let Ok((_lufs, gain_db)) = loudness::estimate_lufs_and_gain_db(Path::new(&t.path)) {
                if db.update_replay_gain_track(t.id, gain_db).is_ok() {
                    count += 1;
                }
            }
        }
        Ok::<usize, String>(count)
    })
    .await
    .map_err(|e| format!("loudness join: {e}"))??;
    let _ = app.emit("library-updated", ScanResult { added: 0, updated, removed: 0, total: 0, errors: 0 });
    Ok(updated)
}

#[tauri::command]
fn set_play_fade_ms(ms: u32, state: State<'_, AppState>) {
    state.audio.set_play_fade_ms(ms);
}

#[tauri::command]
fn set_pause_fade_ms(ms: u32, state: State<'_, AppState>) {
    state.audio.set_pause_fade_ms(ms);
}

#[tauri::command]
fn set_pitch_preserve(enabled: bool, state: State<'_, AppState>) {
    state.audio.set_pitch_preserve(enabled);
}

#[tauri::command]
fn save_track_transition(track_id: i64, crossfade_secs: f32, curve: String, state: State<'_, AppState>) -> Result<(), String> {
    state.db.save_track_transition(track_id, crossfade_secs, &curve)
}

#[tauri::command]
fn get_track_transition(track_id: i64, state: State<'_, AppState>) -> Result<Option<(f32, String)>, String> {
    state.db.get_track_transition(track_id)
}

#[tauri::command]
fn delete_track_transition(track_id: i64, state: State<'_, AppState>) -> Result<(), String> {
    state.db.delete_track_transition(track_id)
}

#[tauri::command]
fn list_track_transitions(state: State<'_, AppState>) -> Result<Vec<TrackTransitionEntry>, String> {
    state.db.list_track_transitions()
}

#[tauri::command]
fn get_tracks(state: State<'_, AppState>) -> Result<Vec<Track>, String> {
    state.db.list_tracks()
}

#[tauri::command]
fn get_folders(state: State<'_, AppState>) -> Result<Vec<FolderEntry>, String> {
    state.db.list_folders()
}

#[tauri::command]
async fn edit_track_tags(
    req: TagEditRequest,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<Track, String> {
    let db = Arc::clone(&state.db);
    let art_dir = state.art_dir.clone();
    let updated = tokio::task::spawn_blocking(move || tagger::edit_track_tags(&db, &art_dir, &req))
        .await
        .map_err(|e| format!("tag edit join: {e}"))??;

    // Refresh SMTC metadata if editing the active track
    if *state.audio.state.track_id.lock() == Some(updated.id) {
        state.smtc.lock().set_metadata(&updated, &state.art_dir);
    }
    let _ = app.emit("track-updated", &updated);
    Ok(updated)
}

#[tauri::command]
async fn import_pxpl_backup(
    path: String,
    passphrase: Option<String>,
    sections: Option<BackupSections>,
    dry_run: Option<bool>,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<BackupImportReport, String> {
    let db = Arc::clone(&state.db);
    let sec = sections.unwrap_or(BackupSections {
        playlists: true,
        favorites: true,
        settings: true,
        bookmarks: true,
        lyrics: true,
        history: true,
    });
    let is_dry = dry_run.unwrap_or(false);
    let report = tokio::task::spawn_blocking(move || {
        backup::import_pxpl(&db, Path::new(&path), passphrase.as_deref(), sec, is_dry)
    })
    .await
    .map_err(|e| format!("import join: {e}"))??;
    if !is_dry {
        let _ = app.emit("library-updated", ScanResult { added: 0, updated: 0, removed: 0, total: 0, errors: 0 });
    }
    Ok(report)
}

#[tauri::command]
async fn import_m3u(
    path: String,
    playlist_name: String,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<(i64, usize, usize), String> {
    let db = Arc::clone(&state.db);
    let res = tokio::task::spawn_blocking(move || {
        playlist_io::import_m3u(&db, Path::new(&path), &playlist_name)
    })
    .await
    .map_err(|e| format!("m3u import join: {e}"))??;
    let _ = app.emit("library-updated", ScanResult { added: 0, updated: 0, removed: 0, total: 0, errors: 0 });
    Ok(res)
}

#[tauri::command]
async fn import_exportify_csv(
    path: String,
    playlist_name: String,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<(i64, usize, usize), String> {
    let db = Arc::clone(&state.db);
    let res = tokio::task::spawn_blocking(move || {
        playlist_io::import_exportify_csv(&db, Path::new(&path), &playlist_name)
    })
    .await
    .map_err(|e| format!("csv import join: {e}"))??;
    let _ = app.emit("library-updated", ScanResult { added: 0, updated: 0, removed: 0, total: 0, errors: 0 });
    Ok(res)
}

#[tauri::command]
async fn export_m3u(playlist_id: i64, out_path: String, state: State<'_, AppState>) -> Result<String, String> {
    let ids = state.db.get_playlist_song_ids(playlist_id)?;
    let all = state.db.list_tracks()?;
    let ordered: Vec<Track> = ids
        .into_iter()
        .filter_map(|id| all.iter().find(|t| t.id == id).cloned())
        .collect();
    tokio::task::spawn_blocking(move || playlist_io::export_m3u(&ordered, Path::new(&out_path)))
        .await
        .map_err(|e| format!("m3u export join: {e}"))?
}

#[tauri::command]
fn get_recently_played_ids(limit: Option<usize>, state: State<'_, AppState>) -> Result<Vec<i64>, String> {
    state.db.get_recently_played_ids(limit.unwrap_or(20).min(100))
}

#[tauri::command]
fn list_bookmarks(state: State<'_, AppState>) -> Result<Vec<AudioBookmark>, String> {
    state.db.list_bookmarks()
}

#[tauri::command]
fn add_bookmark(song_id: i64, label: String, position_ms: u64, state: State<'_, AppState>) -> Result<i64, String> {
    state.db.add_bookmark(song_id, &label, position_ms)
}

#[tauri::command]
fn delete_bookmark(id: i64, state: State<'_, AppState>) -> Result<(), String> {
    state.db.delete_bookmark(id)
}

#[tauri::command]
async fn export_pxpl_backup(path: String, state: State<'_, AppState>) -> Result<String, String> {
    let db = Arc::clone(&state.db);
    tokio::task::spawn_blocking(move || backup::export_pxpl(&db, Path::new(&path)))
        .await
        .map_err(|e| format!("export join: {e}"))?
}

#[tauri::command]
async fn add_folder_and_scan(
    path: String,
    mode: Option<String>,
    state: State<'_, AppState>,
) -> Result<ScanResult, String> {
    let folder_mode = mode.unwrap_or_else(|| "include".to_string());
    state.db.add_folder(&path, &folder_mode)?;
    if folder_mode == "include" {
        let _ = state.db.set_setting("setup_completed", "true");
        let _ = persistence::save_settings_mirror(&state.data_dir, "setup_completed", "true");
    }
    state.watcher.sync_folders(&state.db);
    let db = Arc::clone(&state.db);
    let art_dir = state.art_dir.clone();
    let (res, changed_ids) = tokio::task::spawn_blocking(move || scanner::scan_library_with_ids(&db, &art_dir))
        .await
        .map_err(|e| format!("scan join: {e}"))??;
    if !changed_ids.is_empty() {
        state.cover_worker.enqueue_batch(&changed_ids);
    }
    Ok(res)
}

#[tauri::command]
async fn set_folder_enabled(
    path: String,
    enabled: bool,
    state: State<'_, AppState>,
) -> Result<ScanResult, String> {
    state.db.set_folder_enabled(&path, enabled)?;
    state.watcher.sync_folders(&state.db);
    let db = Arc::clone(&state.db);
    let art_dir = state.art_dir.clone();
    tokio::task::spawn_blocking(move || scanner::scan_library(&db, &art_dir))
        .await
        .map_err(|e| format!("scan join: {e}"))?
}

#[tauri::command]
async fn remove_folder_and_scan(path: String, state: State<'_, AppState>) -> Result<ScanResult, String> {
    state.db.remove_folder(&path)?;
    state.watcher.sync_folders(&state.db);
    let db = Arc::clone(&state.db);
    let art_dir = state.art_dir.clone();
    tokio::task::spawn_blocking(move || scanner::scan_library(&db, &art_dir))
        .await
        .map_err(|e| format!("scan join: {e}"))?
}

#[tauri::command]
async fn rescan_library(state: State<'_, AppState>) -> Result<ScanResult, String> {
    state.watcher.sync_folders(&state.db);
    let db = Arc::clone(&state.db);
    let art_dir = state.art_dir.clone();
    let (res, changed_ids) = tokio::task::spawn_blocking(move || scanner::scan_library_with_ids(&db, &art_dir))
        .await
        .map_err(|e| format!("scan join: {e}"))??;
    if !changed_ids.is_empty() {
        state.cover_worker.enqueue_batch(&changed_ids);
    }
    Ok(res)
}

// ---- Playlists ----

#[tauri::command]
fn get_playlists(state: State<'_, AppState>) -> Result<Vec<PlaylistSummary>, String> {
    state.db.list_playlists()
}

#[tauri::command]
fn create_playlist(
    name: String,
    description: Option<String>,
    song_ids: Option<Vec<i64>>,
    state: State<'_, AppState>,
) -> Result<i64, String> {
    state.db.create_playlist(&name, description.as_deref().unwrap_or(""), song_ids.as_deref().unwrap_or(&[]))
}

#[tauri::command]
fn rename_playlist(id: i64, name: String, description: Option<String>, state: State<'_, AppState>) -> Result<(), String> {
    state.db.rename_playlist(id, &name, description.as_deref())
}

#[tauri::command]
fn delete_playlist(id: i64, state: State<'_, AppState>) -> Result<(), String> {
    state.db.delete_playlist(id)
}

#[tauri::command]
fn get_playlist_song_ids(playlist_id: i64, state: State<'_, AppState>) -> Result<Vec<i64>, String> {
    state.db.get_playlist_song_ids(playlist_id)
}

#[tauri::command]
fn add_songs_to_playlist(playlist_id: i64, song_ids: Vec<i64>, state: State<'_, AppState>) -> Result<(), String> {
    state.db.add_songs_to_playlist(playlist_id, &song_ids)
}

#[tauri::command]
fn replace_playlist_songs(playlist_id: i64, song_ids: Vec<i64>, state: State<'_, AppState>) -> Result<(), String> {
    state.db.replace_playlist_songs(playlist_id, &song_ids)
}

// ---- Playback, Gapless, Crossfade & ReplayGain ----

#[tauri::command]
fn play_track(track_id: i64, state: State<'_, AppState>, app: AppHandle) -> Result<PlaybackSnapshot, String> {
    let track = state.db.get_track(track_id)?.ok_or_else(|| "Track not found".to_string())?;
    let track_path = PathBuf::from(&track.path);
    if !track_path.is_file() {
        return Err(format!("Audio file missing: {}", track.path));
    }
    let _ = state.db.record_play(track_id);
    let rg_mode = state.replay_gain_mode.lock().clone();
    let rg_db = compute_rg_db(&track, &rg_mode);

    let epoch = state.audio.load_and_play(track_id, track_path, track.duration_ms, rg_db);

    // Immediate On-Play priority boost: jump missing or unverified YouTube-rip cover to front of queue!
    if artwork::track_needs_auto_cover(&state.art_dir, &track, state.cover_worker.upgrade_poor_enabled()) {
        state.cover_worker.enqueue_priority(track_id);
    }

    // Only push metadata if this load is still the latest epoch
    if audio::is_epoch_current(epoch, state.audio.state.playback_epoch.load(Ordering::Acquire)) {
        let mut smtc = state.smtc.lock();
        smtc.set_metadata(&track, &state.art_dir);
        smtc.set_playback(true, 0);
        drop(smtc);
        state.discord.update_activity(&track.title, &track.artist, &track.album, true);
    }

    let snap = build_snapshot(&state);
    let _ = app.emit("playback-state", &snap);
    Ok(snap)
}

#[tauri::command]
fn queue_next_track(track_id: Option<i64>, epoch: Option<u64>, state: State<'_, AppState>) -> Result<(), String> {
    let current_epoch = state.audio.state.playback_epoch.load(Ordering::Acquire);
    let target_epoch = epoch.unwrap_or(current_epoch);
    if !audio::is_epoch_current(target_epoch, current_epoch) {
        return Ok(());
    }
    let Some(id) = track_id else {
        state.audio.clear_next();
        return Ok(());
    };
    if let Some(track) = state.db.get_track(id)? {
        let rg_mode = state.replay_gain_mode.lock().clone();
        let rg_db = compute_rg_db(&track, &rg_mode);
        let transition_override = state
            .audio
            .state
            .track_id
            .lock()
            .and_then(|cur_id| state.db.get_track_transition(cur_id).ok().flatten());
        state.audio.queue_next(target_epoch, id, PathBuf::from(&track.path), rg_db, transition_override);
    }
    Ok(())
}

#[tauri::command]
fn restore_track_paused(track_id: i64, position_ms: u64, state: State<'_, AppState>) -> Result<PlaybackSnapshot, String> {
    let track = state.db.get_track(track_id)?.ok_or_else(|| "Track not found".to_string())?;
    let rg_mode = state.replay_gain_mode.lock().clone();
    let rg_db = compute_rg_db(&track, &rg_mode);

    state.audio.load_paused_at(track_id, PathBuf::from(&track.path), track.duration_ms, position_ms, rg_db);

    {
        let mut smtc = state.smtc.lock();
        smtc.set_metadata(&track, &state.art_dir);
        smtc.set_playback(false, position_ms);
    }

    Ok(build_snapshot(&state))
}

#[tauri::command]
fn toggle_playback(state: State<'_, AppState>, app: AppHandle) -> PlaybackSnapshot {
    let playing = state.audio.state.is_playing.load(Ordering::Acquire);
    let next_playing = !playing;
    // Update atomic flag synchronously FIRST so the real-time CPAL callback reacts within < 1 buffer (< 10ms)
    state.audio.state.is_playing.store(next_playing, Ordering::Release);
    if next_playing {
        state.audio.play();
    } else {
        state.audio.pause();
    }
    let pos = state.audio.state.position_ms.load(Ordering::Relaxed);
    state.smtc.lock().set_playback(next_playing, pos);
    if let Some(tid) = *state.audio.state.track_id.lock() {
        if let Ok(Some(tr)) = state.db.get_track(tid) {
            state.discord.update_activity(&tr.title, &tr.artist, &tr.album, next_playing);
        }
    }
    let snap = build_snapshot(&state);
    let _ = app.emit("playback-state", &snap);
    snap
}

#[tauri::command]
fn stop_playback(state: State<'_, AppState>, app: AppHandle) -> PlaybackSnapshot {
    state.audio.stop();
    state.smtc.lock().set_stopped();
    state.discord.update_activity("", "", "", false);
    let snap = build_snapshot(&state);
    let _ = app.emit("playback-state", &snap);
    snap
}

#[tauri::command]
fn seek_playback(position_ms: u64, state: State<'_, AppState>, app: AppHandle) -> PlaybackSnapshot {
    let _epoch = state.audio.seek(position_ms);
    let playing = state.audio.state.is_playing.load(Ordering::Relaxed);
    let pos = state.audio.state.position_ms.load(Ordering::Relaxed);
    state.smtc.lock().set_playback(playing, pos);
    let snap = build_snapshot(&state);
    let _ = app.emit("playback-state", &snap);
    snap
}

#[tauri::command]
fn set_volume(volume: f32, state: State<'_, AppState>) -> PlaybackSnapshot {
    state.audio.set_volume(volume);
    build_snapshot(&state)
}

#[tauri::command]
fn toggle_mute(state: State<'_, AppState>) -> PlaybackSnapshot {
    let m = !state.audio.state.muted.load(Ordering::Relaxed);
    state.audio.set_muted(m);
    build_snapshot(&state)
}

#[tauri::command]
fn set_shuffle(enabled: bool, state: State<'_, AppState>) -> PlaybackSnapshot {
    *state.shuffle.lock() = enabled;
    build_snapshot(&state)
}

#[tauri::command]
fn set_repeat_mode(mode: String, state: State<'_, AppState>) -> PlaybackSnapshot {
    let normalized = match mode.as_str() {
        "one" => "one",
        "all" => "all",
        _ => "off",
    };
    *state.repeat_mode.lock() = normalized.to_string();
    build_snapshot(&state)
}

#[tauri::command]
fn set_crossfade_secs(secs: f32, state: State<'_, AppState>) {
    state.audio.set_crossfade_secs(secs);
}

#[tauri::command]
fn set_fade_ms(ms: u32, state: State<'_, AppState>) {
    state.audio.set_fade_ms(ms);
}

#[tauri::command]
fn set_playback_speed(speed: f32, state: State<'_, AppState>) {
    state.audio.set_playback_speed(speed);
}

#[tauri::command]
fn set_skip_silence(enabled: bool, state: State<'_, AppState>) {
    state.audio.set_skip_silence(enabled);
}

#[tauri::command]
fn set_output_device(device_name: Option<String>, state: State<'_, AppState>) {
    state.audio.set_output_device(device_name);
}

#[tauri::command]
fn get_audio_diagnostics(state: State<'_, AppState>) -> AudioDiagnostics {
    state.audio.diagnostics()
}

#[tauri::command]
fn get_device_capabilities() -> DeviceCapabilities {
    let (output_devices, default_device, output_sample_rate, output_channels) = audio::list_output_devices();
    let cpu_cores = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(1);
    DeviceCapabilities {
        output_devices,
        default_device,
        output_sample_rate,
        output_channels,
        supported_codecs: vec![
            "FLAC".into(), "MP3".into(), "WAV".into(), "M4A / AAC".into(),
            "ALAC".into(), "OGG Vorbis".into(), "OPUS".into(), "AIFF".into(),
        ],
        os: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
        cpu_cores,
        smtc_active: cfg!(target_os = "windows"),
        tray_active: true,
    }
}

#[tauri::command]
fn set_replay_gain_mode(mode: String, state: State<'_, AppState>) {
    let norm = match mode.as_str() {
        "track" => "track",
        "album" => "album",
        _ => "off",
    };
    *state.replay_gain_mode.lock() = norm.to_string();
}

#[tauri::command]
fn set_visualizer_enabled(enabled: bool, state: State<'_, AppState>) {
    state.audio.set_visualizer_enabled(enabled);
}

#[tauri::command]
fn toggle_favorite(track_id: i64, state: State<'_, AppState>) -> Result<bool, String> {
    state.db.toggle_favorite(track_id)
}

#[tauri::command]
fn get_playback_state(state: State<'_, AppState>) -> PlaybackSnapshot {
    build_snapshot(&state)
}

// ---- Equalizer & AutoEQ ----

#[tauri::command]
fn update_eq_settings(settings: EqSettings, state: State<'_, AppState>) {
    state.audio.set_eq(settings);
}

#[tauri::command]
fn get_eq_response(settings: EqSettings, state: State<'_, AppState>) -> Vec<(f64, f64)> {
    let sr = state.audio.state.output_sample_rate.load(Ordering::Relaxed);
    compute_response_curve(&settings, sr)
}

#[tauri::command]
fn get_builtin_eq_presets() -> Vec<BuiltinPreset> {
    builtin_presets()
}

#[tauri::command]
fn get_user_eq_presets(state: State<'_, AppState>) -> Result<Vec<UserEqPreset>, String> {
    state.db.list_user_eq_presets()
}

#[tauri::command]
fn save_user_eq_preset(
    name: String,
    bands_db: [f64; 10],
    bass_boost_db: f64,
    preamp_db: f64,
    state: State<'_, AppState>,
) -> Result<i64, String> {
    state.db.save_user_eq_preset(&name, bands_db, bass_boost_db, preamp_db)
}

#[tauri::command]
fn delete_user_eq_preset(id: i64, state: State<'_, AppState>) -> Result<(), String> {
    state.db.delete_user_eq_preset(id)
}

#[tauri::command]
fn get_autoeq_count() -> usize {
    autoeq::profile_count()
}

#[tauri::command]
async fn search_autoeq(
    query: String,
    rig_filter: Option<String>,
    limit: Option<usize>,
) -> Result<Vec<AutoEqProfile>, String> {
    let lim = limit.unwrap_or(25).min(80);
    tokio::task::spawn_blocking(move || autoeq::search_profiles(&query, rig_filter.as_deref(), lim))
        .await
        .map_err(|e| format!("autoeq join: {e}"))
}

#[tauri::command]
fn get_pinned_eq_presets(state: State<'_, AppState>) -> Result<Vec<String>, String> {
    state.db.list_pinned_eq_presets()
}

#[tauri::command]
fn toggle_pinned_eq_preset(preset_key: String, state: State<'_, AppState>) -> Result<Vec<String>, String> {
    state.db.toggle_pinned_eq_preset(&preset_key)
}

#[tauri::command]
fn get_playlist_eq_assignments(state: State<'_, AppState>) -> Result<Vec<EqAssignment>, String> {
    state.db.list_playlist_eq_assignments()
}

#[tauri::command]
fn set_playlist_eq_assignment(
    playlist_id: i64,
    preset_name: String,
    eq_json: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state.db.set_playlist_eq_assignment(playlist_id, &preset_name, &eq_json)
}

#[tauri::command]
fn remove_playlist_eq_assignment(playlist_id: i64, state: State<'_, AppState>) -> Result<(), String> {
    state.db.remove_playlist_eq_assignment(playlist_id)
}

#[tauri::command]
fn get_device_eq_assignments(state: State<'_, AppState>) -> Result<Vec<EqAssignment>, String> {
    state.db.list_device_eq_assignments()
}

#[tauri::command]
fn set_device_eq_assignment(
    device_name: String,
    preset_name: String,
    eq_json: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state.db.set_device_eq_assignment(&device_name, &preset_name, &eq_json)
}

#[tauri::command]
fn remove_device_eq_assignment(device_name: String, state: State<'_, AppState>) -> Result<(), String> {
    state.db.remove_device_eq_assignment(&device_name)
}

#[tauri::command]
fn parse_autoeq_profile(text: String) -> (f64, Vec<ParametricFilter>) {
    parse_autoeq_text(&text)
}

// ---- Synced Lyrics & Lyrics Studio ----

#[tauri::command]
async fn get_lyrics(
    track_id: i64,
    force_refresh: Option<bool>,
    source_priority: Option<String>,
    allow_online: Option<bool>,
    state: State<'_, AppState>,
) -> Result<LyricsResult, String> {
    let track = state.db.get_track(track_id)?.ok_or_else(|| "Track not found".to_string())?;
    let db = Arc::clone(&state.db);
    let force = force_refresh.unwrap_or(false);
    let priority = source_priority.unwrap_or_else(|| "local_first".to_string());
    let online = allow_online.unwrap_or(true);
    tokio::task::spawn_blocking(move || lyrics::resolve_lyrics(&db, &track, force, &priority, online))
        .await
        .map_err(|e| format!("lyrics join: {e}"))?
}

#[tauri::command]
fn has_sidecar_lrc(track_id: i64, state: State<'_, AppState>) -> Result<bool, String> {
    let Some(track) = state.db.get_track(track_id)? else {
        return Ok(false);
    };
    Ok(lyrics_has_sidecar_lrc(Path::new(&track.path)))
}

#[tauri::command]
async fn search_lyrics_online(query: String) -> Result<Vec<LyricsSearchCandidate>, String> {
    tokio::task::spawn_blocking(move || lyrics::search_online(&query))
        .await
        .map_err(|e| format!("lyrics search join: {e}"))?
}

#[tauri::command]
fn save_lyrics(
    track_id: i64,
    lines: Vec<LyricLine>,
    offset_ms: i64,
    plain_text: Option<String>,
    state: State<'_, AppState>,
) -> Result<LyricsResult, String> {
    let raw_lrc = lyrics::serialize_lrc(&lines);
    state
        .db
        .save_lyrics_cache(track_id, "user", &raw_lrc, plain_text.as_deref(), offset_ms)?;
    Ok(lyrics::build_lyrics_result(
        track_id,
        "user",
        &raw_lrc,
        plain_text.as_deref(),
        offset_ms,
    ))
}

#[tauri::command]
fn apply_lyrics_match(
    track_id: i64,
    synced_lrc: Option<String>,
    plain_text: Option<String>,
    is_instrumental: Option<bool>,
    state: State<'_, AppState>,
) -> Result<LyricsResult, String> {
    if is_instrumental.unwrap_or(false) {
        let raw = "[00:00.00] ♪ Instrumental ♪";
        state.db.save_lyrics_cache(track_id, "instrumental", raw, None, 0)?;
        return Ok(LyricsResult {
            song_id: track_id,
            source: "instrumental".into(),
            is_synced: true,
            lines: vec![LyricLine {
                time_ms: 0,
                text: "Instrumental track".into(),
                is_instrumental: true,
                translation: None,
                romanization: None,
                words: Vec::new(),
            }],
            plain_text: None,
            offset_ms: 0,
            raw_lrc: raw.into(),
        });
    }
    let raw = synced_lrc.unwrap_or_default();
    state
        .db
        .save_lyrics_cache(track_id, "lrclib", &raw, plain_text.as_deref(), 0)?;
    Ok(lyrics::build_lyrics_result(
        track_id,
        "lrclib",
        &raw,
        plain_text.as_deref(),
        0,
    ))
}

#[tauri::command]
fn export_lyrics_file(track_id: i64, lines: Vec<LyricLine>, state: State<'_, AppState>) -> Result<String, String> {
    let track = state.db.get_track(track_id)?.ok_or_else(|| "Track not found".to_string())?;
    let lrc_path = sidecar_lrc_path(Path::new(&track.path))
        .ok_or_else(|| "Cannot determine sidecar .lrc path".to_string())?;
    let raw_lrc = lyrics::serialize_lrc(&lines);
    std::fs::write(&lrc_path, &raw_lrc).map_err(|e| format!("Failed writing .lrc file: {e}"))?;
    state.db.save_lyrics_cache(track_id, "local_lrc", &raw_lrc, None, 0)?;
    Ok(lrc_path.to_string_lossy().to_string())
}

// ---- Dynamic Theming ----

#[tauri::command]
fn get_default_theme() -> ThemePair {
    ThemeEngine::default_theme_pair()
}

#[tauri::command]
fn get_seed_theme(seed_hex: String, palette_style: Option<String>) -> ThemePair {
    let style = palette_style.unwrap_or_else(|| "tonal_spot".to_string());
    ThemeEngine::from_seed_hex(&seed_hex, &style)
}

#[tauri::command]
async fn get_track_theme(
    art_hash: Option<String>,
    palette_style: Option<String>,
    fallback_seed_hex: Option<String>,
    state: State<'_, AppState>,
) -> Result<ThemePair, String> {
    let style = palette_style.unwrap_or_else(|| "tonal_spot".to_string());
    let fallback = fallback_seed_hex.unwrap_or_else(|| "#6C4FF5".to_string());
    let Some(hash) = art_hash.filter(|h| !h.is_empty()) else {
        return Ok(ThemeEngine::from_seed_hex(&fallback, &style));
    };
    let db = Arc::clone(&state.db);
    let themes = Arc::clone(&state.themes);
    let art_dir = state.art_dir.clone();
    tokio::task::spawn_blocking(move || {
        themes
            .get_or_generate(&db, &art_dir, &hash, &style)
            .unwrap_or_else(|_| ThemeEngine::from_seed_hex(&fallback, &style))
    })
    .await
    .map_err(|e| format!("theme join: {e}"))
}

// ---- Canonical Persistence, Encrypted Vault & Auto-Updater ----

#[tauri::command]
fn load_all_persisted_state(state: State<'_, AppState>) -> persistence::PersistedBootstrap {
    persistence::build_bootstrap(&state.db, &state.data_dir, state.vault.masked_map())
}

#[tauri::command]
fn mark_setup_completed(state: State<'_, AppState>) -> Result<(), String> {
    state.db.set_setting("setup_completed", "true")?;
    let _ = persistence::save_settings_mirror(&state.data_dir, "setup_completed", "true");
    Ok(())
}

#[tauri::command]
fn vault_set_secret(key: String, value: String, state: State<'_, AppState>) -> Result<String, String> {
    state.vault.set_secret(&key, &value)
}

#[tauri::command]
fn vault_delete_secret(key: String, state: State<'_, AppState>) -> Result<(), String> {
    state.vault.delete_secret(&key)
}

#[tauri::command]
fn vault_get_masks(state: State<'_, AppState>) -> std::collections::BTreeMap<String, String> {
    state.vault.masked_map()
}

#[tauri::command]
async fn check_app_update() -> Result<updater::AppUpdateInfo, String> {
    tokio::task::spawn_blocking(updater::check_latest_release)
        .await
        .map_err(|e| format!("update join: {e}"))?
}

#[tauri::command]
async fn download_and_install_update(
    setup_url: String,
    setup_name: String,
    sums_url: String,
    app: AppHandle,
) -> Result<(), String> {
    let handle = app.clone();
    tokio::task::spawn_blocking(move || {
        updater::download_verify_and_launch(&handle, &setup_url, &setup_name, &sums_url)
    })
    .await
    .map_err(|e| format!("install join: {e}"))??;
    // Exit cleanly so the verified NSIS installer never hits a locked executable!
    app.exit(0);
    Ok(())
}

// ---- Settings ----

#[tauri::command]
fn save_setting(key: String, value_json: String, state: State<'_, AppState>) -> Result<(), String> {
    state.db.set_setting(&key, &value_json)?;
    let _ = persistence::save_settings_mirror(&state.data_dir, &key, &value_json);
    Ok(())
}

#[tauri::command]
fn load_setting(key: String, state: State<'_, AppState>) -> Result<Option<String>, String> {
    Ok(state
        .db
        .get_setting(&key)?
        .or_else(|| persistence::load_settings_mirror(&state.data_dir, &key)))
}

#[tauri::command]
fn get_db_stats(state: State<'_, AppState>) -> Result<DbStats, String> {
    state.db.db_stats(&state.art_dir)
}

#[tauri::command]
fn vacuum_db(state: State<'_, AppState>) -> Result<(), String> {
    state.db.vacuum_db()
}

#[tauri::command]
fn clear_lyrics_cache(state: State<'_, AppState>) -> Result<(), String> {
    state.db.clear_lyrics_cache()
}

#[tauri::command]
fn clear_art_cache(state: State<'_, AppState>) -> Result<u64, String> {
    let mut removed = 0u64;
    if let Ok(entries) = std::fs::read_dir(&state.art_dir) {
        for e in entries.filter_map(|e| e.ok()) {
            if let Ok(meta) = e.metadata() {
                if meta.is_file() && std::fs::remove_file(e.path()).is_ok() {
                    removed += meta.len();
                }
            }
        }
    }
    Ok(removed)
}

#[tauri::command]
fn reset_settings(state: State<'_, AppState>) -> Result<(), String> {
    state.db.reset_settings()
}

#[tauri::command]
fn factory_reset(state: State<'_, AppState>) -> Result<(), String> {
    state.audio.stop();
    state.db.factory_reset()
}

#[tauri::command]
async fn check_github_updates(channel: String) -> Result<ReleaseCheckResult, String> {
    tokio::task::spawn_blocking(move || {
        let client = reqwest::blocking::Client::builder()
            .user_agent("PixelPlayer-PC/0.5 (https://github.com/PixelPlayerHQ/PixelPlayer)")
            .timeout(Duration::from_secs(10))
            .build()
            .map_err(|e| format!("HTTP client error: {e}"))?;
        let resp = client
            .get("https://api.github.com/repos/PixelPlayerHQ/PixelPlayer/releases?per_page=10")
            .send()
            .map_err(|e| format!("Network error checking GitHub: {e}"))?;
        if !resp.status().is_success() {
            return Err(format!("GitHub API returned HTTP {}", resp.status()));
        }
        let releases: Vec<serde_json::Value> = resp
            .json()
            .map_err(|e| format!("Parse GitHub response: {e}"))?;
        let want_alpha = channel.eq_ignore_ascii_case("alpha");
        let chosen = releases
            .iter()
            .find(|r| {
                let pre = r.get("prerelease").and_then(|v| v.as_bool()).unwrap_or(false);
                if want_alpha { true } else { !pre }
            })
            .or_else(|| releases.first())
            .ok_or_else(|| "No releases found".to_string())?;
        let tag = chosen.get("tag_name").and_then(|v| v.as_str()).unwrap_or("unknown").to_string();
        let pub_at = chosen.get("published_at").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let url = chosen.get("html_url").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let is_pre = chosen.get("prerelease").and_then(|v| v.as_bool()).unwrap_or(false);
        let body = chosen.get("body").and_then(|v| v.as_str()).unwrap_or("").lines().take(6).collect::<Vec<_>>().join("\n");
        Ok(ReleaseCheckResult {
            latest_tag: tag,
            published_at: pub_at,
            html_url: url,
            is_prerelease: is_pre,
            summary: body,
        })
    })
    .await
    .map_err(|e| format!("update check join: {e}"))?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .register_uri_scheme_protocol("pxart", |_ctx, request| {
            let data_dir = persistence::canonical_data_dir();
            let art_dir = data_dir.join("art");
            let raw_path = request.uri().path().trim_start_matches('/');
            let hash = raw_path.split('?').next().unwrap_or("").trim();

            let file_path = if hash == "profile_avatar" {
                let av = data_dir.join("profile_avatar.jpg");
                av.is_file().then_some(av)
            } else if let Some(id_str) = hash.strip_prefix("override/") {
                id_str.parse::<i64>().ok().and_then(|tid| {
                    let ov = artwork::override_file_path(&data_dir, tid);
                    ov.is_file().then_some(ov)
                })
            } else {
                find_art_file(&art_dir, hash)
            };

            if let Some(fp) = file_path {
                if let Ok(bytes) = std::fs::read(&fp) {
                    let mime = if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
                        Some("image/png")
                    } else if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
                        Some("image/webp")
                    } else if bytes.starts_with(b"\xff\xd8\xff") {
                        Some("image/jpeg")
                    } else {
                        None
                    };
                    if let Some(ct) = mime {
                        return Response::builder()
                            .status(StatusCode::OK)
                            .header(header::CONTENT_TYPE, ct)
                            .header(header::CACHE_CONTROL, "no-store, max-age=0")
                            .body(bytes)
                            .unwrap();
                    }
                }
            }
            Response::builder().status(StatusCode::NOT_FOUND).body(Vec::new()).unwrap()
        })
        .on_window_event(|window, event| {
            if window.label() == "main" {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    let st = window.state::<AppState>();
                    if st.close_to_tray.load(Ordering::Relaxed) {
                        api.prevent_close();
                        let _ = window.hide();
                    }
                }
            }
        })
        .setup(|app| {
            let data_dir = persistence::canonical_data_dir();
            let _migrated = persistence::migrate_legacy_data_if_needed(&data_dir);
            crash::install_hook(&data_dir);
            let db_path = data_dir.join("pixelplayer.db");
            let art_dir = data_dir.join("art");
            let _ = std::fs::create_dir_all(&art_dir);

            let db = Arc::new(Database::open(&db_path).expect("failed to open sqlite db"));
            let vault = Arc::new(vault::SecretVault::open(&data_dir));

            // One-time scrub moving any plaintext legacy API keys/tokens into DPAPI vault.bin
            if let Ok(Some(raw_prefs)) = db.get_setting("preferences") {
                if let Some(scrubbed) = vault::migrate_plaintext_prefs_secrets(&vault, &raw_prefs) {
                    let _ = db.set_setting("preferences", &scrubbed);
                    let _ = persistence::save_settings_mirror(&data_dir, "preferences", &scrubbed);
                }
            }
            let audio = Arc::new(AudioEngine::new());
            let themes = Arc::new(ThemeEngine::new());

            #[cfg(target_os = "windows")]
            let hwnd_ptr = app
                .get_webview_window("main")
                .and_then(|w| w.hwnd().ok())
                .map(|h| h.0 as *mut std::ffi::c_void);
            #[cfg(not(target_os = "windows"))]
            let hwnd_ptr = None;

            let smtc = Mutex::new(SmtcBridge::init(app.handle(), hwnd_ptr));
            let cover_worker = Arc::new(artwork::AutoCoverWorker::start(
                app.handle().clone(),
                Arc::clone(&db),
                art_dir.clone(),
            ));
            let watcher = LibraryWatcher::start(
                app.handle().clone(),
                Arc::clone(&db),
                art_dir.clone(),
                Arc::clone(&cover_worker),
            );

            // Register AppState IMMEDIATELY before starting folder sync, cover sweep, or tray setup
            // so WebView2 IPC calls from the very first frame never hit "state not managed"!
            app.manage(AppState {
                db: Arc::clone(&db),
                audio: Arc::clone(&audio),
                themes,
                cover_worker: Arc::clone(&cover_worker),
                vault: Arc::clone(&vault),
                smtc,
                discord: Arc::new(discord_rpc::DiscordRpc::new()),
                watcher,
                art_dir: art_dir.clone(),
                data_dir,
                shuffle: Mutex::new(false),
                repeat_mode: Mutex::new("off".to_string()),
                replay_gain_mode: Mutex::new("off".to_string()),
                close_to_tray: AtomicBool::new(false),
            });

            app.state::<AppState>().watcher.sync_folders(&db);

            // Trigger 2: Quiet startup sweep (2s after launch) upgrading missing & YouTube-rip covers automatically
            {
                let sw_db = Arc::clone(&db);
                let sw_art = art_dir.clone();
                let sw_worker = Arc::clone(&cover_worker);
                std::thread::Builder::new()
                    .name("pixelplayer-cover-sweep".into())
                    .spawn(move || {
                        std::thread::sleep(Duration::from_secs(2));
                        if !sw_worker.is_enabled() {
                            return;
                        }
                        if let Ok(tracks) = sw_db.list_tracks() {
                            let upgrade = sw_worker.upgrade_poor_enabled();
                            let now_s = std::time::SystemTime::now()
                                .duration_since(std::time::UNIX_EPOCH)
                                .unwrap_or_default()
                                .as_secs() as i64;
                            let cooldown_s = 6 * 3600; // Retry failed misses after 6 hours
                            let ids: Vec<i64> = tracks
                                .into_iter()
                                .filter(|t| {
                                    artwork::track_needs_auto_cover(&sw_art, t, upgrade)
                                        && now_s.saturating_sub(t.art_checked_at.unwrap_or(0)) >= cooldown_s
                                })
                                .map(|t| t.id)
                                .collect();
                            if !ids.is_empty() {
                                sw_worker.enqueue_batch(&ids);
                            }
                        }
                    })
                    .ok();
            }

            // Build Windows System Tray menu
            let show_item = MenuItem::with_id(app, "show", "Show PixelPlayer", true, None::<&str>)?;
            let sep1 = PredefinedMenuItem::separator(app)?;
            let play_item = MenuItem::with_id(app, "toggle", "Play / Pause", true, None::<&str>)?;
            let next_item = MenuItem::with_id(app, "next", "Next Track", true, None::<&str>)?;
            let prev_item = MenuItem::with_id(app, "prev", "Previous Track", true, None::<&str>)?;
            let shuffle_item = MenuItem::with_id(app, "shuffle_all", "Shuffle All", true, None::<&str>)?;
            let sleep_item = MenuItem::with_id(app, "sleep_30", "Sleep Timer (30m)", true, None::<&str>)?;
            let sep2 = PredefinedMenuItem::separator(app)?;
            let widget_item = MenuItem::with_id(app, "widget", "Toggle Mini Widget", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "Quit PixelPlayer", true, None::<&str>)?;
            let tray_menu = Menu::with_items(
                app,
                &[&show_item, &sep1, &play_item, &next_item, &prev_item, &shuffle_item, &sleep_item, &sep2, &widget_item, &quit_item],
            )?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&tray_menu)
                .tooltip("PixelPlayer")
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "show" => show_main(app),
                    "toggle" => {
                        let _ = app.emit("smtc-control", SmtcControlEvent { action: "toggle".into(), position_ms: None });
                    }
                    "next" => {
                        let _ = app.emit("smtc-control", SmtcControlEvent { action: "next".into(), position_ms: None });
                    }
                    "prev" => {
                        let _ = app.emit("smtc-control", SmtcControlEvent { action: "previous".into(), position_ms: None });
                    }
                    "shuffle_all" => {
                        let _ = app.emit("automation-cmd", "shuffle_all".to_string());
                    }
                    "sleep_30" => {
                        let _ = app.emit("automation-cmd", "sleep_30".to_string());
                    }
                    "widget" => toggle_widget_window(app),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main(tray.app_handle());
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            let _ = tray_builder.build(app);

            // Loopback automation IPC listener (Tasker/MacroDroid equivalent: TCP 127.0.0.1:47391)
            let ipc_handle = app.handle().clone();
            std::thread::Builder::new()
                .name("pixelplayer-ipc".into())
                .spawn(move || {
                    use std::io::Read;
                    if let Ok(listener) = std::net::TcpListener::bind("127.0.0.1:47391") {
                        for conn in listener.incoming().flatten() {
                            let mut conn = conn;
                            let mut buf = [0u8; 64];
                            if let Ok(n) = conn.read(&mut buf) {
                                let cmd = String::from_utf8_lossy(&buf[..n]).trim().to_ascii_lowercase();
                                if matches!(cmd.as_str(), "play" | "pause" | "toggle" | "next" | "previous" | "prev") {
                                    let norm = if cmd == "prev" { "previous" } else { cmd.as_str() };
                                    let _ = ipc_handle.emit("smtc-control", SmtcControlEvent { action: norm.into(), position_ms: None });
                                } else if cmd == "shuffle_all" || cmd == "sleep_30" {
                                    let _ = ipc_handle.emit("automation-cmd", cmd);
                                }
                            }
                        }
                    }
                })
                .ok();

            // Background event thread
            let handle = app.handle().clone();
            std::thread::Builder::new()
                .name("pixelplayer-events".into())
                .spawn(move || {
                    let mut was_playing = false;
                    let mut last_error: Option<String> = None;
                    let mut last_state_emit = Instant::now();
                    let mut last_smtc_emit = Instant::now();
                    loop {
                        std::thread::sleep(Duration::from_millis(32));
                        let st = handle.state::<AppState>();

                        if let Some((epoch, new_id)) = st.audio.take_transitioned_track() {
                            if audio::is_epoch_current(epoch, st.audio.state.playback_epoch.load(Ordering::Acquire)) {
                                let _ = st.db.record_play(new_id);
                                if let Ok(Some(track)) = st.db.get_track(new_id) {
                                    let mut smtc = st.smtc.lock();
                                    smtc.set_metadata(&track, &st.art_dir);
                                    smtc.set_playback(true, 0);
                                    drop(smtc);
                                    st.discord.update_activity(&track.title, &track.artist, &track.album, true);
                                }
                                let _ = handle.emit("track-transitioned", TrackEndedEvent { epoch, track_id: new_id });
                            }
                        }

                        if let Some((epoch, ended_id)) = st.audio.take_ended_track() {
                            if audio::is_epoch_current(epoch, st.audio.state.playback_epoch.load(Ordering::Acquire)) {
                                let _ = handle.emit("track-ended", TrackEndedEvent { epoch, track_id: ended_id });
                            }
                        }

                        if st.audio.take_output_disconnected() {
                            let _ = handle.emit("output-disconnected", true);
                        }

                        let playing = st.audio.state.is_playing.load(Ordering::Relaxed);
                        let cur_error = st.audio.state.error.lock().clone();

                        if playing && st.audio.state.visualizer_enabled.load(Ordering::Relaxed) {
                            let bands = st.audio.snapshot_spectrum();
                            let _ = handle.emit("visualizer-frame", &bands);
                        }

                        if (playing && last_state_emit.elapsed() >= Duration::from_millis(80))
                            || playing != was_playing
                            || cur_error != last_error
                        {
                            let snap = build_snapshot(&st);
                            let _ = handle.emit("playback-state", &snap);
                            last_state_emit = Instant::now();
                            if playing != was_playing || last_smtc_emit.elapsed() >= Duration::from_secs(1) {
                                st.smtc.lock().set_playback(playing, snap.position_ms);
                                last_smtc_emit = Instant::now();
                            }
                            was_playing = playing;
                            last_error = cur_error;
                        }
                    }
                })
                .expect("spawn event emitter");

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            set_close_to_tray,
            toggle_widget,
            show_main_window,
            reveal_in_explorer,
            get_crash_reports,
            clear_crash_reports,
            get_repo_contributors,
            save_profile_avatar,
            clear_profile_avatar,
            has_profile_avatar,
            get_listening_stats,
            create_recap_mix,
            call_ai,
            search_radio_stations,
            list_radio_favorites,
            toggle_radio_favorite,
            listenbrainz_validate,
            listenbrainz_scrobble,
            flush_scrobble_queue,
            subsonic_ping,
            subsonic_search,
            jellyfin_ping,
            musicbrainz_lookup,
            download_cloud_track,
            set_discord_rpc_enabled,
            get_tracks,
            fetch_track_artwork,
            get_core_title,
            update_lyrics_offset,
            reset_track_lyrics,
            validate_lrc_content,
            search_official_covers,
            apply_official_cover,
            fetch_all_missing_covers,
            reprocess_art_letterboxes,
            set_auto_crop_art,
            set_auto_cover_config,
            get_cover_fetch_logs,
            clear_cover_fetch_logs,
            get_track_waveform,
            scan_library_loudness,
            set_play_fade_ms,
            set_pause_fade_ms,
            set_pitch_preserve,
            save_track_transition,
            get_track_transition,
            delete_track_transition,
            list_track_transitions,
            set_songs_hidden,
            bulk_edit_tags,
            reorder_playlists,
            merge_playlists,
            get_track_chapters,
            scan_cue_sheets,
            play_external_file,
            get_folders,
            add_folder_and_scan,
            set_folder_enabled,
            remove_folder_and_scan,
            rescan_library,
            edit_track_tags,
            import_pxpl_backup,
            export_pxpl_backup,
            import_m3u,
            import_exportify_csv,
            export_m3u,
            get_recently_played_ids,
            list_bookmarks,
            add_bookmark,
            delete_bookmark,
            get_playlists,
            create_playlist,
            rename_playlist,
            delete_playlist,
            get_playlist_song_ids,
            add_songs_to_playlist,
            replace_playlist_songs,
            play_track,
            queue_next_track,
            restore_track_paused,
            toggle_playback,
            stop_playback,
            seek_playback,
            set_volume,
            toggle_mute,
            set_shuffle,
            set_repeat_mode,
            set_crossfade_secs,
            set_fade_ms,
            set_playback_speed,
            set_skip_silence,
            set_output_device,
            get_audio_diagnostics,
            get_device_capabilities,
            set_replay_gain_mode,
            set_visualizer_enabled,
            toggle_favorite,
            get_playback_state,
            update_eq_settings,
            get_eq_response,
            get_builtin_eq_presets,
            get_user_eq_presets,
            save_user_eq_preset,
            delete_user_eq_preset,
            search_autoeq,
            get_autoeq_count,
            get_pinned_eq_presets,
            toggle_pinned_eq_preset,
            get_playlist_eq_assignments,
            set_playlist_eq_assignment,
            remove_playlist_eq_assignment,
            get_device_eq_assignments,
            set_device_eq_assignment,
            remove_device_eq_assignment,
            parse_autoeq_profile,
            get_lyrics,
            has_sidecar_lrc,
            search_lyrics_online,
            save_lyrics,
            apply_lyrics_match,
            export_lyrics_file,
            get_default_theme,
            get_seed_theme,
            get_track_theme,
            load_all_persisted_state,
            mark_setup_completed,
            vault_set_secret,
            vault_delete_secret,
            vault_get_masks,
            check_app_update,
            download_and_install_update,
            save_setting,
            load_setting,
            get_db_stats,
            vacuum_db,
            clear_lyrics_cache,
            clear_art_cache,
            reset_settings,
            factory_reset,
            check_github_updates,
        ])
        .run(tauri::generate_context!())
        .expect("error while running PixelPlayer");
}
