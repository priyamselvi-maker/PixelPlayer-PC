use crate::db::Database;
use crate::models::Track;
use std::path::Path;

fn norm(s: &str) -> String {
    s.to_lowercase()
        .chars()
        .map(|c| if c.is_alphanumeric() { c } else { ' ' })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

/// Import `.m3u` / `.m3u8` playlist file by matching paths first, then `#EXTINF` title/artist.
pub fn import_m3u(db: &Database, file_path: &Path, playlist_name: &str) -> Result<(i64, usize, usize), String> {
    let raw = std::fs::read_to_string(file_path).map_err(|e| format!("Read M3U failed: {e}"))?;
    let tracks = db.list_tracks()?;
    let mut matched = Vec::new();
    let mut total = 0usize;
    let mut last_extinf: Option<String> = None;

    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with("#EXTM3U") {
            continue;
        }
        if let Some(info) = trimmed.strip_prefix("#EXTINF:") {
            last_extinf = info.split_once(',').map(|(_, t)| t.trim().to_string());
            continue;
        }
        if trimmed.starts_with('#') {
            continue;
        }
        total += 1;
        let norm_line = trimmed.replace('/', "\\").to_lowercase();
        let file_stem = Path::new(trimmed)
            .file_stem()
            .and_then(|s| s.to_str())
            .map(norm)
            .unwrap_or_default();

        if let Some(t) = tracks.iter().find(|t| {
            t.path.replace('/', "\\").to_lowercase() == norm_line
                || (!file_stem.is_empty() && norm(&t.title) == file_stem)
        }) {
            matched.push(t.id);
        } else if let Some(info) = last_extinf.take() {
            let parts: Vec<&str> = info.split(" - ").collect();
            let q_title = if parts.len() >= 2 { norm(parts[1]) } else { norm(&info) };
            let q_artist = if parts.len() >= 2 { norm(parts[0]) } else { String::new() };
            if let Some(t) = tracks.iter().find(|t| {
                norm(&t.title) == q_title
                    && (q_artist.is_empty() || norm(&t.artist).contains(&q_artist))
            }) {
                matched.push(t.id);
            }
        }
    }

    let pid = db.create_playlist(playlist_name, "Imported from M3U", &matched)?;
    Ok((pid, matched.len(), total))
}

/// Import Exportify CSV (`Track Name,Artist Name(s),...`) by matching Title + Artist.
pub fn import_exportify_csv(db: &Database, file_path: &Path, playlist_name: &str) -> Result<(i64, usize, usize), String> {
    let raw = std::fs::read_to_string(file_path).map_err(|e| format!("Read CSV failed: {e}"))?;
    let tracks = db.list_tracks()?;
    let mut lines = raw.lines();
    let Some(header_line) = lines.next() else {
        return Err("Empty CSV file".into());
    };
    let headers: Vec<String> = parse_csv_row(header_line)
        .into_iter()
        .map(|h| h.trim().to_lowercase())
        .collect();
    let title_col = headers
        .iter()
        .position(|h| h.contains("track name") || h == "title")
        .unwrap_or(0);
    let artist_col = headers
        .iter()
        .position(|h| h.contains("artist"))
        .unwrap_or(1);

    let mut matched = Vec::new();
    let mut total = 0usize;
    for row in lines {
        if row.trim().is_empty() {
            continue;
        }
        let cols = parse_csv_row(row);
        let q_title = cols.get(title_col).map(|s| norm(s)).unwrap_or_default();
        let q_artist = cols.get(artist_col).map(|s| norm(s)).unwrap_or_default();
        if q_title.is_empty() {
            continue;
        }
        total += 1;
        let exact = tracks.iter().find(|t| {
            let tt = norm(&t.title);
            let ta = norm(&t.artist);
            tt == q_title && !q_artist.is_empty() && (q_artist.contains(&ta) || ta.contains(&q_artist))
        });
        let found = exact.or_else(|| tracks.iter().find(|t| norm(&t.title) == q_title));
        if let Some(t) = found {
            matched.push(t.id);
        }
    }
    let pid = db.create_playlist(playlist_name, "Imported from Exportify CSV", &matched)?;
    Ok((pid, matched.len(), total))
}

/// Export a playlist to standard UTF-8 `.m3u8`.
pub fn export_m3u(playlist_tracks: &[Track], out_path: &Path) -> Result<String, String> {
    let mut out = String::from("#EXTM3U\n");
    for t in playlist_tracks {
        let secs = t.duration_ms / 1000;
        out.push_str(&format!("#EXTINF:{secs},{} - {}\n{}\n", t.artist, t.title, t.path));
    }
    std::fs::write(out_path, out).map_err(|e| format!("Write M3U failed: {e}"))?;
    Ok(out_path.to_string_lossy().to_string())
}

fn parse_csv_row(line: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut cur = String::new();
    let mut in_quotes = false;
    let mut chars = line.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '"' {
            if in_quotes && chars.peek() == Some(&'"') {
                cur.push('"');
                let _ = chars.next();
            } else {
                in_quotes = !in_quotes;
            }
        } else if c == ',' && !in_quotes {
            out.push(cur);
            cur = String::new();
        } else {
            cur.push(c);
        }
    }
    out.push(cur);
    out
}
