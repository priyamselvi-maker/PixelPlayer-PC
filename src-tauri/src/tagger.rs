use crate::db::Database;
use crate::models::{BulkTagEditRequest, TagEditRequest, Track};
use lofty::config::WriteOptions;
use lofty::file::{AudioFile, TaggedFileExt};
use lofty::picture::{MimeType, Picture, PictureType};
use lofty::probe::Probe;
use lofty::tag::{Accessor, ItemKey, Tag};
use sha2::{Digest, Sha256};
use std::path::Path;
use std::time::UNIX_EPOCH;

/// Write updated metadata and optional front cover art directly to the audio file via `lofty`,
/// then update SQLite and the cached `pxart://` artwork folder.
pub fn edit_track_tags(
    db: &Database,
    art_dir: &Path,
    req: &TagEditRequest,
) -> Result<Track, String> {
    let mut track = db
        .get_track(req.track_id)?
        .ok_or_else(|| "Track not found".to_string())?;
    let path = Path::new(&track.path);
    if !path.is_file() {
        return Err("Audio file no longer exists on disk".into());
    }

    let mut tagged = Probe::open(path)
        .map_err(|e| format!("Failed opening file: {e}"))?
        .read()
        .map_err(|e| format!("Failed reading tags: {e}"))?;

    let tag_type = tagged.primary_tag_type();
    if tagged.primary_tag().is_none() {
        tagged.insert_tag(Tag::new(tag_type));
    }
    let tag = tagged
        .primary_tag_mut()
        .ok_or_else(|| "Unable to create writable tag container".to_string())?;

    tag.set_title(req.title.trim().to_string());
    tag.set_artist(req.artist.trim().to_string());
    tag.set_album(req.album.trim().to_string());

    let aa = req.album_artist.trim();
    if aa.is_empty() {
        tag.remove_key(&ItemKey::AlbumArtist);
    } else {
        tag.insert_text(ItemKey::AlbumArtist, aa.to_string());
    }

    let g = req.genre.trim();
    if g.is_empty() {
        tag.remove_genre();
    } else {
        tag.set_genre(g.to_string());
    }

    match req.year {
        Some(y) if y > 0 => tag.set_year(y as u32),
        _ => tag.remove_year(),
    }

    match req.track_no {
        Some(n) if n > 0 => tag.set_track(n as u32),
        _ => tag.remove_track(),
    }

    // Optional new embedded cover art
    let mut new_art_hash = track.art_hash.clone();
    if let Some(cover_path_str) = req.cover_image_path.as_deref().filter(|s| !s.trim().is_empty()) {
        let cover_path = Path::new(cover_path_str);
        let bytes = std::fs::read(cover_path).map_err(|e| format!("Read cover image: {e}"))?;
        let mime = match cover_path
            .extension()
            .and_then(|e| e.to_str())
            .map(|s| s.to_ascii_lowercase())
            .as_deref()
        {
            Some("png") => MimeType::Png,
            _ => MimeType::Jpeg,
        };
        let ext = if mime == MimeType::Png { "png" } else { "jpg" };

        let pic = Picture::new_unchecked(PictureType::CoverFront, Some(mime), None, bytes.clone());
        // Replace existing front covers while preserving non-cover pictures
        tag.remove_picture_type(PictureType::CoverFront);
        tag.push_picture(pic);

        let mut hasher = Sha256::new();
        hasher.update(&bytes);
        let hash: String = hasher.finalize().iter().take(16).map(|b| format!("{b:02x}")).collect();
        std::fs::create_dir_all(art_dir).map_err(|e| format!("Create art dir: {e}"))?;
        let out = art_dir.join(format!("{hash}.{ext}"));
        if !out.exists() {
            std::fs::write(&out, &bytes).map_err(|e| format!("Cache art: {e}"))?;
        }
        new_art_hash = Some(hash);
    }

    tagged
        .save_to_path(path, WriteOptions::default())
        .map_err(|e| format!("Failed saving tags to file (is it playing or read-only?): {e}"))?;

    // Refresh track struct & persist to SQLite
    let meta = std::fs::metadata(path).map_err(|e| e.to_string())?;
    track.title = if req.title.trim().is_empty() {
        track.title
    } else {
        req.title.trim().to_string()
    };
    track.artist = if req.artist.trim().is_empty() {
        "Unknown Artist".into()
    } else {
        req.artist.trim().to_string()
    };
    track.album = if req.album.trim().is_empty() {
        "Unknown Album".into()
    } else {
        req.album.trim().to_string()
    };
    track.album_artist = aa.to_string();
    track.genre = g.to_string();
    track.year = req.year.filter(|&y| y > 0);
    track.track_no = req.track_no.filter(|&n| n > 0);
    track.art_hash = new_art_hash;
    track.file_size = meta.len();
    track.mtime = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs() as i64)
        .unwrap_or(track.mtime);

    db.upsert_song(&track)?;
    Ok(track)
}

/// Apply shared metadata fields across multiple selected tracks via `lofty`.
pub fn bulk_edit_tags(db: &Database, req: &BulkTagEditRequest) -> Result<usize, String> {
    let mut updated = 0usize;
    for &id in &req.track_ids {
        let Ok(Some(mut track)) = db.get_track(id) else {
            continue;
        };
        let path = Path::new(&track.path);
        if !path.is_file() {
            continue;
        }
        let Ok(mut tagged) = Probe::open(path).and_then(|p| p.read()) else {
            continue;
        };
        let tag_type = tagged.primary_tag_type();
        if tagged.primary_tag().is_none() {
            tagged.insert_tag(Tag::new(tag_type));
        }
        let Some(tag) = tagged.primary_tag_mut() else {
            continue;
        };
        if let Some(a) = req.artist.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            tag.set_artist(a.to_string());
            track.artist = a.to_string();
        }
        if let Some(al) = req.album.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            tag.set_album(al.to_string());
            track.album = al.to_string();
        }
        if let Some(aa) = req.album_artist.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            tag.insert_text(ItemKey::AlbumArtist, aa.to_string());
            track.album_artist = aa.to_string();
        }
        if let Some(g) = req.genre.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            tag.set_genre(g.to_string());
            track.genre = g.to_string();
        }
        if let Some(y) = req.year.filter(|&y| y > 0) {
            tag.set_year(y as u32);
            track.year = Some(y);
        }
        if tagged.save_to_path(path, WriteOptions::default()).is_ok() {
            if let Ok(meta) = std::fs::metadata(path) {
                track.file_size = meta.len();
                track.mtime = meta
                    .modified()
                    .ok()
                    .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                    .map(|d| d.as_secs() as i64)
                    .unwrap_or(track.mtime);
            }
            if db.upsert_song(&track).is_ok() {
                updated += 1;
            }
        }
    }
    Ok(updated)
}
