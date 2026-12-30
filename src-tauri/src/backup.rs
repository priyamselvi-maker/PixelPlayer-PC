use crate::db::Database;
use crate::models::{BackupImportReport, BackupSections, Track};
use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Nonce};
use hmac::Hmac;
use pbkdf2::pbkdf2;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::io::{Cursor, Read, Write};
use std::path::Path;
use zip::write::SimpleFileOptions;
use zip::{ZipArchive, ZipWriter};

const PXPL_MAGIC: &[u8] = b"PXPL";
const ENC_MARKER: &[u8] = b"EC01";

#[derive(Debug, Clone, Deserialize, Serialize)]
struct BackupSongMetadata {
    #[serde(default)]
    title: String,
    #[serde(default)]
    artist: String,
    #[serde(default)]
    album: String,
    #[serde(default)]
    duration: i64,
}

#[derive(Debug, Clone, Deserialize)]
struct AndroidPlaylist {
    #[serde(default)]
    name: String,
    #[serde(default, alias = "songIds")]
    song_ids: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
struct AndroidPlaylistsPayload {
    #[serde(default)]
    playlists: Vec<AndroidPlaylist>,
    #[serde(default, alias = "songMetadata")]
    song_metadata: HashMap<String, BackupSongMetadata>,
}

#[derive(Debug, Clone, Deserialize)]
struct AndroidFavoriteEntry {
    #[serde(alias = "songId", alias = "song_id")]
    song_id: serde_json::Value,
    #[serde(default)]
    metadata: Option<BackupSongMetadata>,
}

#[derive(Debug, Clone, Deserialize)]
struct AndroidPrefEntry {
    #[serde(default)]
    key: String,
    #[serde(default)]
    value: serde_json::Value,
}

fn norm_text(s: &str) -> String {
    let cleaned: String = s
        .to_lowercase()
        .chars()
        .map(|c| if c.is_alphanumeric() { c } else { ' ' })
        .collect();
    cleaned.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn primary_artist_norm(s: &str) -> String {
    let first = s.split([',', ';', '&', '/']).next().unwrap_or(s);
    norm_text(first)
}

fn find_local_match<'a>(meta: &BackupSongMetadata, tracks: &'a [Track]) -> Option<&'a Track> {
    let nt = norm_text(&meta.title);
    if nt.is_empty() {
        return None;
    }
    let na = norm_text(&meta.artist);
    let np = primary_artist_norm(&meta.artist);
    let dur_ms = meta.duration.max(0) as u64;

    // 1. Exact normalized title + artist
    if !na.is_empty() {
        if let Some(t) = tracks
            .iter()
            .find(|t| norm_text(&t.title) == nt && norm_text(&t.artist) == na)
        {
            return Some(t);
        }
    }

    // 2. Normalized title + primary artist (handles "Artist A, Artist B" differences)
    if !np.is_empty() {
        if let Some(t) = tracks
            .iter()
            .find(|t| norm_text(&t.title) == nt && primary_artist_norm(&t.artist) == np)
        {
            return Some(t);
        }
    }

    // 3. Normalized title + duration tolerance (±3s)
    if dur_ms > 0 {
        if let Some(t) = tracks.iter().find(|t| {
            norm_text(&t.title) == nt && (t.duration_ms as i64 - dur_ms as i64).abs() <= 3000
        }) {
            return Some(t);
        }
    }

    None
}

fn decrypt_pxpl_v4(data: &[u8], passphrase: &str) -> Result<Vec<u8>, String> {
    // Layout: "PXPL" (4) + "EC01" (4) + salt (16) + iv (12) + iter_be (4) + ciphertext
    if data.len() < 40 {
        return Err("Encrypted .pxpl file is truncated".into());
    }
    let salt = &data[8..24];
    let iv = &data[24..36];
    let iter = u32::from_be_bytes([data[36], data[37], data[38], data[39]]);
    if iter == 0 || iter > 5_000_000 {
        return Err("Corrupted .pxpl encryption header".into());
    }
    let ciphertext = &data[40..];

    let mut key = [0u8; 32];
    pbkdf2::<Hmac<Sha256>>(passphrase.as_bytes(), salt, iter, &mut key)
        .map_err(|e| format!("Key derivation failed: {e}"))?;

    let cipher = Aes256Gcm::new_from_slice(&key).map_err(|e| format!("Cipher init failed: {e}"))?;
    cipher
        .decrypt(Nonce::from_slice(iv), ciphertext)
        .map_err(|_| "Incorrect passphrase or corrupted .pxpl archive".into())
}

pub fn import_pxpl(
    db: &Database,
    file_path: &Path,
    passphrase: Option<&str>,
    sections: BackupSections,
    dry_run: bool,
) -> Result<BackupImportReport, String> {
    let raw = std::fs::read(file_path).map_err(|e| format!("Failed reading backup file: {e}"))?;
    if raw.len() < 6 {
        return Err("Backup file is too small or empty".into());
    }

    let zip_bytes = if &raw[..4] == PXPL_MAGIC {
        if raw.len() >= 8 && &raw[4..8] == ENC_MARKER {
            let pw = passphrase
                .filter(|s| !s.is_empty())
                .ok_or_else(|| "ENCRYPTED_NEEDS_PASSWORD".to_string())?;
            decrypt_pxpl_v4(&raw, pw)?
        } else if &raw[4..6] == b"PK" {
            raw[4..].to_vec()
        } else {
            return Err("Unsupported legacy .pxpl v2 gzip format (export a v3/v4 backup from Android PixelPlayer)".into());
        }
    } else if &raw[..2] == b"PK" {
        raw
    } else {
        return Err("Not a valid .pxpl or ZIP backup archive".into());
    };

    let mut archive = ZipArchive::new(Cursor::new(zip_bytes))
        .map_err(|e| format!("Failed opening .pxpl ZIP container: {e}"))?;

    let tracks = db.list_tracks()?;
    let mut song_meta: HashMap<String, BackupSongMetadata> = HashMap::new();

    if let Ok(mut f) = archive.by_name("song_metadata.json") {
        let mut s = String::new();
        if f.read_to_string(&mut s).is_ok() {
            if let Ok(m) = serde_json::from_str::<HashMap<String, BackupSongMetadata>>(&s) {
                song_meta.extend(m);
            }
        }
    }

    let mut playlists_imported = 0usize;
    let mut playlist_songs_matched = 0usize;
    let mut playlist_songs_total = 0usize;

    if sections.playlists {
        if let Ok(mut f) = archive.by_name("playlists.json") {
            let mut s = String::new();
            if f.read_to_string(&mut s).is_ok() {
                let parsed_pls: Vec<AndroidPlaylist> =
                    if let Ok(obj) = serde_json::from_str::<AndroidPlaylistsPayload>(&s) {
                        song_meta.extend(obj.song_metadata);
                        obj.playlists
                    } else {
                        serde_json::from_str::<Vec<AndroidPlaylist>>(&s).unwrap_or_default()
                    };

                for pl in parsed_pls {
                    if pl.name.trim().is_empty() {
                        continue;
                    }
                    let mut matched_ids = Vec::new();
                    for sid in &pl.song_ids {
                        playlist_songs_total += 1;
                        if let Some(meta) = song_meta.get(sid) {
                            if let Some(local) = find_local_match(meta, &tracks) {
                                matched_ids.push(local.id);
                                playlist_songs_matched += 1;
                            }
                        }
                    }
                    if dry_run {
                        playlists_imported += 1;
                    } else if db.create_playlist(&pl.name, "Imported from .pxpl backup", &matched_ids).is_ok() {
                        playlists_imported += 1;
                    }
                }
            }
        }
    }

    let mut favorites_matched = 0usize;
    let mut favorites_total = 0usize;

    if sections.favorites {
        if let Ok(mut f) = archive.by_name("favorites.json") {
            let mut s = String::new();
            if f.read_to_string(&mut s).is_ok() {
                let entries: Vec<AndroidFavoriteEntry> = serde_json::from_str(&s).unwrap_or_default();
                favorites_total = entries.len();
                for entry in entries {
                    let id_key = match &entry.song_id {
                        serde_json::Value::String(st) => st.clone(),
                        serde_json::Value::Number(n) => n.to_string(),
                        _ => continue,
                    };
                    let meta_opt = entry.metadata.as_ref().or_else(|| song_meta.get(&id_key));
                    if let Some(meta) = meta_opt {
                        if let Some(local) = find_local_match(meta, &tracks) {
                            if !dry_run && !local.is_favorite {
                                let _ = db.toggle_favorite(local.id);
                            }
                            favorites_matched += 1;
                        }
                    }
                }
            }
        }
    }

    let mut settings_applied = 0usize;
    if sections.settings {
        if let Ok(mut f) = archive.by_name("global_settings.json") {
            let mut s = String::new();
            if f.read_to_string(&mut s).is_ok() {
                if let Ok(entries) = serde_json::from_str::<Vec<AndroidPrefEntry>>(&s) {
                    for e in entries {
                        if e.key == "crossfade_duration" || e.key == "album_art_palette_style" {
                            if !dry_run {
                                let _ = db.set_setting(
                                    &format!("android_{}", e.key),
                                    &e.value.to_string(),
                                );
                            }
                            settings_applied += 1;
                        }
                    }
                }
            }
        }
    }

    let verb = if dry_run { "Preview:" } else { "Imported" };
    let message = format!(
        "{verb} {playlists_imported} playlists ({playlist_songs_matched}/{playlist_songs_total} songs matched), {favorites_matched}/{favorites_total} favorites, {settings_applied} settings."
    );

    Ok(BackupImportReport {
        playlists_imported,
        playlist_songs_matched,
        playlist_songs_total,
        favorites_matched,
        favorites_total,
        settings_applied,
        dry_run,
        message,
    })
}

/// Export a plain `.pxpl` v3 backup archive (compatible with Android PixelPlayer structure).
pub fn export_pxpl(db: &Database, out_path: &Path) -> Result<String, String> {
    let tracks = db.list_tracks()?;
    let playlists = db.list_playlists()?;
    let track_map: HashMap<i64, &Track> = tracks.iter().map(|t| (t.id, t)).collect();

    let mut song_meta: HashMap<String, BackupSongMetadata> = HashMap::new();
    let mut pl_entries = Vec::new();
    for pl in &playlists {
        let ids = db.get_playlist_song_ids(pl.id)?;
        let str_ids: Vec<String> = ids.iter().map(|i| i.to_string()).collect();
        for id in &ids {
            if let Some(t) = track_map.get(id) {
                song_meta.insert(
                    id.to_string(),
                    BackupSongMetadata {
                        title: t.title.clone(),
                        artist: t.artist.clone(),
                        album: t.album.clone(),
                        duration: t.duration_ms as i64,
                    },
                );
            }
        }
        pl_entries.push(serde_json::json!({
            "id": pl.id.to_string(),
            "name": pl.name,
            "songIds": str_ids,
        }));
    }

    let fav_entries: Vec<serde_json::Value> = tracks
        .iter()
        .filter(|t| t.is_favorite)
        .map(|t| {
            song_meta.insert(
                t.id.to_string(),
                BackupSongMetadata {
                    title: t.title.clone(),
                    artist: t.artist.clone(),
                    album: t.album.clone(),
                    duration: t.duration_ms as i64,
                },
            );
            serde_json::json!({
                "songId": t.id,
                "isFavorite": true,
                "metadata": {
                    "title": t.title,
                    "artist": t.artist,
                    "album": t.album,
                    "duration": t.duration_ms,
                }
            })
        })
        .collect();

    let mut buf = Cursor::new(Vec::<u8>::new());
    {
        let mut zip = ZipWriter::new(&mut buf);
        let opts = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);

        let playlists_json = serde_json::to_string(&serde_json::json!({ "playlists": pl_entries }))
            .map_err(|e| e.to_string())?;
        let favorites_json = serde_json::to_string(&fav_entries).map_err(|e| e.to_string())?;
        let meta_json = serde_json::to_string(&song_meta).map_err(|e| e.to_string())?;

        let sha = |b: &[u8]| format!("sha256:{:x}", Sha256::digest(b));
        let manifest = serde_json::json!({
            "schemaVersion": 4,
            "appVersion": "0.4.0-windows",
            "modules": {
                "playlists": { "checksum": sha(playlists_json.as_bytes()), "entryCount": pl_entries.len(), "sizeBytes": playlists_json.len() },
                "favorites": { "checksum": sha(favorites_json.as_bytes()), "entryCount": fav_entries.len(), "sizeBytes": favorites_json.len() },
                "song_metadata": { "checksum": sha(meta_json.as_bytes()), "entryCount": song_meta.len(), "sizeBytes": meta_json.len() }
            }
        })
        .to_string();

        for (name, content) in [
            ("playlists.json", playlists_json),
            ("favorites.json", favorites_json),
            ("song_metadata.json", meta_json),
            ("manifest.json", manifest),
        ] {
            zip.start_file(name, opts).map_err(|e| e.to_string())?;
            zip.write_all(content.as_bytes()).map_err(|e| e.to_string())?;
        }
        zip.finish().map_err(|e| e.to_string())?;
    }

    let mut final_bytes = Vec::with_capacity(4 + buf.get_ref().len());
    final_bytes.extend_from_slice(PXPL_MAGIC);
    final_bytes.extend_from_slice(buf.get_ref());
    std::fs::write(out_path, final_bytes).map_err(|e| format!("Failed writing .pxpl file: {e}"))?;
    Ok(out_path.to_string_lossy().to_string())
}
