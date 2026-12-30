use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChapterItem {
    pub title: String,
    pub start_ms: u64,
}

/// Read chapter markers from a sidecar `.chapters.txt`, MP4 `chpl` atom, or ID3v2 `CHAP` frames.
pub fn read_chapters(audio_path: &Path) -> Vec<ChapterItem> {
    // 1. Sidecar `<stem>.chapters.txt` (e.g. `00:00 Intro`)
    if let (Some(parent), Some(stem)) = (audio_path.parent(), audio_path.file_stem().and_then(|s| s.to_str())) {
        let sidecar = parent.join(format!("{stem}.chapters.txt"));
        if sidecar.is_file() {
            if let Ok(text) = std::fs::read_to_string(&sidecar) {
                let items = parse_text_chapters(&text);
                if !items.is_empty() {
                    return items;
                }
            }
        }
    }

    let ext = audio_path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();

    // Limit metadata read to first 4 MB to stay lightweight
    let Ok(bytes) = read_head_bytes(audio_path, 4 * 1024 * 1024) else {
        return Vec::new();
    };

    if ext == "mp3" {
        return parse_id3_chap_frames(&bytes);
    }
    if matches!(ext.as_str(), "m4a" | "m4b" | "mp4" | "aac") {
        return parse_mp4_chpl(&bytes);
    }
    Vec::new()
}

fn read_head_bytes(path: &Path, max_len: usize) -> std::io::Result<Vec<u8>> {
    use std::io::Read;
    let mut f = std::fs::File::open(path)?;
    let mut buf = vec![0u8; max_len];
    let n = f.read(&mut buf)?;
    buf.truncate(n);
    Ok(buf)
}

fn parse_text_chapters(text: &str) -> Vec<ChapterItem> {
    let mut out = Vec::new();
    for line in text.lines() {
        let t = line.trim();
        let Some((ts, title)) = t.split_once(' ') else { continue };
        let parts: Vec<&str> = ts.split(':').collect();
        let start_ms = match parts.len() {
            3 => {
                let h = parts[0].parse::<u64>().ok();
                let m = parts[1].parse::<u64>().ok();
                let s = parts[2].parse::<u64>().ok();
                match (h, m, s) {
                    (Some(h), Some(m), Some(s)) => (h * 3600 + m * 60 + s) * 1000,
                    _ => continue,
                }
            }
            2 => {
                let m = parts[0].parse::<u64>().ok();
                let s = parts[1].parse::<u64>().ok();
                match (m, s) {
                    (Some(m), Some(s)) => (m * 60 + s) * 1000,
                    _ => continue,
                }
            }
            _ => continue,
        };
        let label = title.trim();
        if !label.is_empty() {
            out.push(ChapterItem {
                title: label.to_string(),
                start_ms,
            });
        }
    }
    out.sort_by_key(|c| c.start_ms);
    out
}

fn parse_id3_chap_frames(data: &[u8]) -> Vec<ChapterItem> {
    let mut out = Vec::new();
    if data.len() < 10 || &data[0..3] != b"ID3" {
        return out;
    }
    let mut pos = 0usize;
    while pos + 20 < data.len() {
        if let Some(idx) = data[pos..].windows(4).position(|w| w == b"CHAP") {
            let start = pos + idx;
            if start + 10 >= data.len() {
                break;
            }
            let size = u32::from_be_bytes([
                data[start + 4],
                data[start + 5],
                data[start + 6],
                data[start + 7],
            ]) as usize;
            let body_start = start + 10;
            let body_end = (body_start + size).min(data.len());
            if body_end <= body_start + 17 {
                pos = start + 4;
                continue;
            }
            let body = &data[body_start..body_end];
            if let Some(nul) = body.iter().position(|&b| b == 0) {
                if nul + 17 <= body.len() {
                    let start_ms = u32::from_be_bytes([
                        body[nul + 1],
                        body[nul + 2],
                        body[nul + 3],
                        body[nul + 4],
                    ]) as u64;
                    let mut title = format!("Chapter {}", out.len() + 1);
                    let sub = &body[nul + 17..];
                    if let Some(tit_idx) = sub.windows(4).position(|w| w == b"TIT2") {
                        if tit_idx + 11 < sub.len() {
                            let tsize = u32::from_be_bytes([
                                sub[tit_idx + 4],
                                sub[tit_idx + 5],
                                sub[tit_idx + 6],
                                sub[tit_idx + 7],
                            ]) as usize;
                            let tstart = tit_idx + 11;
                            let tend = (tstart + tsize.saturating_sub(1)).min(sub.len());
                            if tend > tstart {
                                let s = String::from_utf8_lossy(&sub[tstart..tend])
                                    .trim_matches('\0')
                                    .trim()
                                    .to_string();
                                if !s.is_empty() {
                                    title = s;
                                }
                            }
                        }
                    }
                    out.push(ChapterItem { title, start_ms });
                }
            }
            pos = body_end;
        } else {
            break;
        }
    }
    out.sort_by_key(|c| c.start_ms);
    out
}

fn parse_mp4_chpl(data: &[u8]) -> Vec<ChapterItem> {
    let mut out = Vec::new();
    let Some(idx) = data.windows(4).position(|w| w == b"chpl") else {
        return out;
    };
    if idx + 13 >= data.len() {
        return out;
    }
    // Box layout: size(4) + "chpl"(4) + version/flags(4) + reserved(4) + count(1)
    let count = data[idx + 12] as usize;
    let mut pos = idx + 13;
    for i in 0..count {
        if pos + 9 >= data.len() {
            break;
        }
        // 100-nanosecond units
        let ts_100ns = u64::from_be_bytes([
            data[pos],
            data[pos + 1],
            data[pos + 2],
            data[pos + 3],
            data[pos + 4],
            data[pos + 5],
            data[pos + 6],
            data[pos + 7],
        ]);
        let title_len = data[pos + 8] as usize;
        pos += 9;
        if pos + title_len > data.len() {
            break;
        }
        let title = String::from_utf8_lossy(&data[pos..pos + title_len])
            .trim()
            .to_string();
        pos += title_len;
        out.push(ChapterItem {
            title: if title.is_empty() { format!("Chapter {}", i + 1) } else { title },
            start_ms: ts_100ns / 10_000,
        });
    }
    out.sort_by_key(|c| c.start_ms);
    out
}
