use crate::db::Database;
use crate::models::{ScanResult, Track};
use lofty::file::{AudioFile, TaggedFileExt};
use lofty::picture::{MimeType, PictureType};
use lofty::probe::Probe;
use lofty::tag::Accessor;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;
use walkdir::WalkDir;

const AUDIO_EXTENSIONS: &[&str] = &["flac", "mp3", "wav", "m4a", "aac", "ogg", "opus", "aiff", "alac"];

pub fn scan_library(db: &Database, art_dir: &Path) -> Result<ScanResult, String> {
    scan_library_with_ids(db, art_dir).map(|(res, _)| res)
}

pub fn scan_library_with_ids(db: &Database, art_dir: &Path) -> Result<(ScanResult, Vec<i64>), String> {
    std::fs::create_dir_all(art_dir).map_err(|e| format!("create art dir: {e}"))?;

    let folders = db.list_folders()?;
    let include_dirs: Vec<PathBuf> = folders
        .iter()
        .filter(|f| f.enabled && f.mode == "include")
        .map(|f| PathBuf::from(&f.path))
        .collect();
    let exclude_dirs: Vec<String> = folders
        .iter()
        .filter(|f| f.enabled && f.mode == "exclude")
        .map(|f| normalize_path(&f.path))
        .collect();

    let existing = db.existing_song_fingerprints()?;
    let mut seen_paths = HashSet::new();
    let mut changed_ids = Vec::new();
    let mut added = 0usize;
    let mut updated = 0usize;
    let mut errors = 0usize;

    for root in include_dirs {
        if !root.exists() {
            continue;
        }
        for entry in WalkDir::new(&root)
            .follow_links(true)
            .into_iter()
            .filter_map(|e| e.ok())
        {
            if !entry.file_type().is_file() {
                continue;
            }
            let path = entry.path();
            if !is_audio_file(path) {
                continue;
            }
            let path_str = path.to_string_lossy().to_string();
            let norm = normalize_path(&path_str);
            if exclude_dirs.iter().any(|ex| norm.starts_with(ex)) {
                continue;
            }
            seen_paths.insert(path_str.clone());

            let meta = match entry.metadata() {
                Ok(m) => m,
                Err(_) => {
                    errors += 1;
                    continue;
                }
            };
            let file_size = meta.len();
            let mtime = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_secs() as i64)
                .unwrap_or(0);

            if let Some(&(_, old_mtime, old_size)) = existing.get(&path_str) {
                if old_mtime == mtime && old_size == file_size {
                    continue;
                }
            }

            match read_track(path, file_size, mtime, art_dir) {
                Ok(track) => match db.upsert_song(&track) {
                    Ok(true) => {
                        added += 1;
                        if let Ok(fps) = db.existing_song_fingerprints() {
                            if let Some(&(id, _, _)) = fps.get(&path_str) {
                                changed_ids.push(id);
                            }
                        }
                    }
                    Ok(false) => {
                        updated += 1;
                        if let Some(&(id, _, _)) = existing.get(&path_str) {
                            changed_ids.push(id);
                        }
                    }
                    Err(_) => errors += 1,
                },
                Err(_) => errors += 1,
            }
        }
    }

    // Remove songs whose files disappeared or whose folder was removed
    let removed_ids: Vec<i64> = existing
        .iter()
        .filter(|(path, _)| !seen_paths.contains(*path))
        .map(|(_, (id, _, _))| *id)
        .collect();
    let removed = db.delete_songs_by_ids(&removed_ids)?;

    let total = db.list_tracks()?.len();
    Ok((
        ScanResult {
            added,
            updated,
            removed,
            total,
            errors,
        },
        changed_ids,
    ))
}

fn is_audio_file(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|ext| AUDIO_EXTENSIONS.contains(&ext.to_ascii_lowercase().as_str()))
        .unwrap_or(false)
}

fn normalize_path(p: &str) -> String {
    p.replace('/', "\\").to_ascii_lowercase()
}

fn read_track(path: &Path, file_size: u64, mtime: i64, art_dir: &Path) -> Result<Track, String> {
    let fallback_title = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("Unknown Track")
        .to_string();
    let codec = path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_uppercase();

    let tagged = Probe::open(path)
        .map_err(|e| e.to_string())?
        .read()
        .map_err(|e| e.to_string())?;

    let props = tagged.properties();
    let duration_ms = props.duration().as_millis() as u64;
    let bitrate = props.audio_bitrate();
    let sample_rate = props.sample_rate();
    let bit_depth = props.bit_depth();
    let channels = props.channels();

    let tag = tagged.primary_tag().or_else(|| tagged.first_tag());

    let (title, artist, album_artist, album, genre, year, track_no, disc_no, art_hash, rg_track, rg_album, is_explicit) =
        if let Some(tag) = tag {
            let title = tag
                .title()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or(fallback_title);
            let artist = tag
                .artist()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| "Unknown Artist".to_string());
            let album_artist = tag
                .get_string(&lofty::tag::ItemKey::AlbumArtist)
                .map(|s| s.trim().to_string())
                .unwrap_or_default();
            let album = tag
                .album()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| "Unknown Album".to_string());
            let genre = tag
                .genre()
                .map(|s| s.trim().to_string())
                .unwrap_or_default();
            let year = tag.year().map(|y| y as i64);
            let track_no = tag.track().map(|n| n as i64);
            let disc_no = tag.disk().map(|n| n as i64);
            let rg_track = parse_replay_gain(tag.get_string(&lofty::tag::ItemKey::ReplayGainTrackGain));
            let rg_album = parse_replay_gain(tag.get_string(&lofty::tag::ItemKey::ReplayGainAlbumGain));
            let is_explicit = detect_explicit(tag);

            let pic = tag
                .pictures()
                .iter()
                .find(|p| p.pic_type() == PictureType::CoverFront)
                .or_else(|| tag.pictures().first());
            let art_hash = pic.and_then(|p| cache_artwork(art_dir, p.data(), p.mime_type()));

            (
                title,
                artist,
                album_artist,
                album,
                genre,
                year,
                track_no,
                disc_no,
                art_hash,
                rg_track,
                rg_album,
                is_explicit,
            )
        } else {
            (
                fallback_title,
                "Unknown Artist".to_string(),
                String::new(),
                "Unknown Album".to_string(),
                String::new(),
                None,
                None,
                None,
                find_folder_cover(path, art_dir),
                None,
                None,
                false,
            )
        };

    // Fallback to sidecar cover.jpg / folder.jpg if track had no embedded picture
    let final_art_hash = art_hash.or_else(|| find_folder_cover(path, art_dir));

    Ok(Track {
        id: 0,
        path: path.to_string_lossy().to_string(),
        title,
        artist,
        album_artist,
        album,
        genre,
        year,
        track_no,
        disc_no,
        duration_ms,
        bitrate,
        sample_rate,
        bit_depth,
        channels,
        codec,
        file_size,
        mtime,
        art_hash: final_art_hash,
        art_version: 1,
        art_source: None,
        art_checked_at: None,
        replay_gain_track: rg_track,
        replay_gain_album: rg_album,
        is_favorite: false,
        is_explicit,
        is_hidden: false,
        play_count: 0,
        last_played_at: None,
        date_added: 0,
    })
}

fn detect_explicit(tag: &lofty::tag::Tag) -> bool {
    for item in tag.items() {
        let key_dbg = format!("{:?}", item.key()).to_ascii_lowercase();
        if key_dbg.contains("explicit") || key_dbg.contains("itunesadvisory") || key_dbg.contains("advisory") {
            if let Some(val) = item.value().text() {
                let v = val.trim().to_ascii_lowercase();
                if matches!(v.as_str(), "1" | "4" | "true" | "yes" | "explicit") {
                    return true;
                }
            }
        }
    }
    false
}

fn parse_replay_gain(val: Option<&str>) -> Option<f64> {
    let raw = val?.trim().to_ascii_lowercase();
    let cleaned = raw.replace("db", "").trim().to_string();
    cleaned.parse::<f64>().ok().map(|v| v.clamp(-24.0, 24.0))
}

fn cache_artwork(art_dir: &Path, data: &[u8], _mime: Option<&MimeType>) -> Option<String> {
    crate::artwork::save_normalized_artwork(art_dir, data)
}

fn find_folder_cover(audio_path: &Path, art_dir: &Path) -> Option<String> {
    let parent = audio_path.parent()?;
    for name in ["cover.jpg", "cover.png", "folder.jpg", "folder.png", "front.jpg", "cover.webp"] {
        let candidate = parent.join(name);
        if candidate.is_file() {
            if let Ok(bytes) = std::fs::read(&candidate) {
                return cache_artwork(art_dir, &bytes, None);
            }
        }
    }
    None
}
