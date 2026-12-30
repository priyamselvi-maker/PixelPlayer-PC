use serde::{Deserialize, Serialize};
use std::path::Path;
use walkdir::WalkDir;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CueTrack {
    pub track_no: u32,
    pub title: String,
    pub performer: String,
    pub start_ms: u64,
    pub audio_file: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CueSheet {
    pub cue_path: String,
    pub album: String,
    pub performer: String,
    pub tracks: Vec<CueTrack>,
}

/// Parse a standard `.cue` sheet file into indexed virtual tracks.
pub fn parse_cue_file(path: &Path) -> Result<CueSheet, String> {
    let raw = std::fs::read_to_string(path).map_err(|e| format!("Read .cue failed: {e}"))?;
    let parent = path.parent().unwrap_or_else(|| Path::new(""));
    let mut album = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("Unknown Album")
        .to_string();
    let mut performer = String::new();
    let mut cur_file = String::new();
    let mut cur_track: Option<CueTrack> = None;
    let mut tracks = Vec::new();

    for line in raw.lines() {
        let t = line.trim();
        let upper = t.to_ascii_uppercase();

        if upper.starts_with("FILE ") {
            if let Some(name) = extract_quoted(t) {
                cur_file = parent.join(name).to_string_lossy().to_string();
            }
        } else if upper.starts_with("TRACK ") {
            if let Some(prev) = cur_track.take() {
                tracks.push(prev);
            }
            let num = t
                .split_whitespace()
                .nth(1)
                .and_then(|n| n.parse::<u32>().ok())
                .unwrap_or(tracks.len() as u32 + 1);
            cur_track = Some(CueTrack {
                track_no: num,
                title: format!("Track {num}"),
                performer: performer.clone(),
                start_ms: 0,
                audio_file: cur_file.clone(),
            });
        } else if upper.starts_with("TITLE ") {
            if let Some(val) = extract_quoted(t) {
                if let Some(ct) = cur_track.as_mut() {
                    ct.title = val;
                } else {
                    album = val;
                }
            }
        } else if upper.starts_with("PERFORMER ") {
            if let Some(val) = extract_quoted(t) {
                if let Some(ct) = cur_track.as_mut() {
                    ct.performer = val;
                } else {
                    performer = val;
                }
            }
        } else if upper.starts_with("INDEX 01 ") {
            if let Some(ct) = cur_track.as_mut() {
                if let Some(ts) = t.split_whitespace().nth(2) {
                    ct.start_ms = parse_cue_time(ts);
                }
            }
        }
    }
    if let Some(last) = cur_track.take() {
        tracks.push(last);
    }

    Ok(CueSheet {
        cue_path: path.to_string_lossy().to_string(),
        album,
        performer,
        tracks,
    })
}

pub fn scan_cue_sheets_in_dirs(dirs: &[String]) -> Vec<CueSheet> {
    let mut out = Vec::new();
    for dir in dirs {
        let root = Path::new(dir);
        if !root.exists() {
            continue;
        }
        for entry in WalkDir::new(root).follow_links(true).into_iter().filter_map(|e| e.ok()) {
            if !entry.file_type().is_file() {
                continue;
            }
            let ext = entry
                .path()
                .extension()
                .and_then(|e| e.to_str())
                .map(|s| s.to_ascii_lowercase());
            if ext.as_deref() == Some("cue") {
                if let Ok(sheet) = parse_cue_file(entry.path()) {
                    if !sheet.tracks.is_empty() {
                        out.push(sheet);
                    }
                }
            }
        }
    }
    out
}

fn extract_quoted(line: &str) -> Option<String> {
    let q1 = line.find('"')?;
    let rest = &line[q1 + 1..];
    let q2 = rest.find('"')?;
    Some(rest[..q2].to_string())
}

/// CUE timestamps are `MM:SS:FF` where FF is CD frames (75 per second).
fn parse_cue_time(ts: &str) -> u64 {
    let parts: Vec<&str> = ts.split(':').collect();
    if parts.len() != 3 {
        return 0;
    }
    let m = parts[0].parse::<u64>().unwrap_or(0);
    let s = parts[1].parse::<u64>().unwrap_or(0);
    let f = parts[2].parse::<u64>().unwrap_or(0);
    m * 60_000 + s * 1000 + (f * 1000 / 75)
}
