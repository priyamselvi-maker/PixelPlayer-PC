use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Track {
    pub id: i64,
    pub path: String,
    pub title: String,
    pub artist: String,
    pub album_artist: String,
    pub album: String,
    pub genre: String,
    pub year: Option<i64>,
    pub track_no: Option<i64>,
    pub disc_no: Option<i64>,
    pub duration_ms: u64,
    pub bitrate: Option<u32>,
    pub sample_rate: Option<u32>,
    pub bit_depth: Option<u8>,
    pub channels: Option<u8>,
    pub codec: String,
    pub file_size: u64,
    pub mtime: i64,
    pub art_hash: Option<String>,
    #[serde(default)]
    pub art_version: i64,
    #[serde(default)]
    pub art_source: Option<String>,
    #[serde(default)]
    pub art_checked_at: Option<i64>,
    pub replay_gain_track: Option<f64>,
    pub replay_gain_album: Option<f64>,
    pub is_favorite: bool,
    pub is_explicit: bool,
    pub is_hidden: bool,
    pub play_count: i64,
    pub last_played_at: Option<i64>,
    pub date_added: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderEntry {
    pub path: String,
    pub mode: String,
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaylistSummary {
    pub id: i64,
    pub name: String,
    pub description: String,
    pub song_count: usize,
    pub cover_art_hash: Option<String>,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioBookmark {
    pub id: i64,
    pub song_id: i64,
    pub label: String,
    pub position_ms: u64,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanResult {
    pub added: usize,
    pub updated: usize,
    pub removed: usize,
    pub total: usize,
    pub errors: usize,
}

pub type ColorSchemeTokens = BTreeMap<String, String>;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThemePair {
    pub light: ColorSchemeTokens,
    pub dark: ColorSchemeTokens,
    pub seed_hex: String,
    pub is_neutral: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaybackSnapshot {
    pub track_id: Option<i64>,
    pub is_playing: bool,
    pub position_ms: u64,
    pub duration_ms: u64,
    pub playback_epoch: u64,
    pub seek_epoch: u64,
    pub volume: f32,
    pub is_muted: bool,
    pub shuffle: bool,
    pub repeat_mode: String,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrackEndedEvent {
    pub epoch: u64,
    pub track_id: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SmtcControlEvent {
    pub action: String,
    pub position_ms: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserEqPreset {
    pub id: i64,
    pub name: String,
    pub bands_db: [f64; 10],
    pub bass_boost_db: f64,
    pub preamp_db: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricWord {
    pub start_ms: u64,
    pub end_ms: u64,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricLine {
    pub time_ms: u64,
    pub text: String,
    pub is_instrumental: bool,
    #[serde(default)]
    pub translation: Option<String>,
    #[serde(default)]
    pub romanization: Option<String>,
    #[serde(default)]
    pub words: Vec<LyricWord>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricsResult {
    pub song_id: i64,
    pub source: String,
    pub is_synced: bool,
    pub lines: Vec<LyricLine>,
    pub plain_text: Option<String>,
    pub offset_ms: i64,
    pub raw_lrc: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricsSearchCandidate {
    pub id: i64,
    pub track_name: String,
    pub artist_name: String,
    pub album_name: String,
    pub duration_ms: u64,
    pub has_synced: bool,
    pub is_instrumental: bool,
    pub synced_lyrics: Option<String>,
    pub plain_lyrics: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TagEditRequest {
    pub track_id: i64,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub album_artist: String,
    pub genre: String,
    pub year: Option<i64>,
    pub track_no: Option<i64>,
    pub cover_image_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BulkTagEditRequest {
    pub track_ids: Vec<i64>,
    pub artist: Option<String>,
    pub album: Option<String>,
    pub album_artist: Option<String>,
    pub genre: Option<String>,
    pub year: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupSections {
    pub playlists: bool,
    pub favorites: bool,
    pub settings: bool,
    pub bookmarks: bool,
    pub lyrics: bool,
    pub history: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupImportReport {
    pub playlists_imported: usize,
    pub playlist_songs_matched: usize,
    pub playlist_songs_total: usize,
    pub favorites_matched: usize,
    pub favorites_total: usize,
    pub settings_applied: usize,
    pub dry_run: bool,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioDiagnostics {
    pub active_decoder: String,
    pub active_codec: String,
    pub source_sample_rate: u32,
    pub output_sample_rate: u32,
    pub resampling_active: bool,
    pub buffer_frames: usize,
    pub underrun_count: u64,
    pub crossfade_secs: f32,
    pub fade_ms: u32,
    pub speed: f32,
    pub pitch_preserve: bool,
    pub skip_silence: bool,
    pub eq_enabled: bool,
    pub parametric_bands_active: usize,
    pub autoeq_name: Option<String>,
    pub crossfeed_label: String,
    pub night_mode_label: String,
    pub virtualizer_pct: u32,
    pub loudness_db: f64,
    pub balance: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EqAssignment {
    pub target_id: String,
    pub preset_name: String,
    pub eq_json: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrackTransitionEntry {
    pub song_id: i64,
    pub crossfade_secs: f32,
    pub curve: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceCapabilities {
    pub output_devices: Vec<String>,
    pub default_device: String,
    pub output_sample_rate: u32,
    pub output_channels: u16,
    pub supported_codecs: Vec<String>,
    pub os: String,
    pub arch: String,
    pub cpu_cores: usize,
    pub smtc_active: bool,
    pub tray_active: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DbStats {
    pub schema_version: u32,
    pub songs: i64,
    pub playlists: i64,
    pub favorites: i64,
    pub lyrics_cached: i64,
    pub play_history: i64,
    pub bookmarks: i64,
    pub db_size_bytes: u64,
    pub art_cache_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CoverFetchLogEntry {
    pub track_id: i64,
    pub title: String,
    pub status: String,
    pub provider: String,
    pub score: i64,
    pub dimensions: String,
    pub error: Option<String>,
    pub at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReleaseCheckResult {
    pub latest_tag: String,
    pub published_at: String,
    pub html_url: String,
    pub is_prerelease: bool,
    pub summary: String,
}
