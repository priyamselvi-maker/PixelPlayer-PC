use crate::db::Database;
use crate::models::{LyricLine, LyricWord, LyricsResult, LyricsSearchCandidate, Track};
use lofty::file::TaggedFileExt;
use lofty::probe::Probe;
use lofty::tag::ItemKey;
use serde::Deserialize;
use std::path::{Path, PathBuf};
use std::time::Duration;

const USER_AGENT: &str = "PixelPlayer-PC/1.0 (https://github.com/PixelPlayerHQ/PixelPlayer)";

#[derive(Debug, Deserialize)]
struct LrcLibResponse {
    id: Option<i64>,
    #[serde(alias = "trackName", alias = "track_name")]
    track_name: Option<String>,
    #[serde(alias = "artistName", alias = "artist_name")]
    artist_name: Option<String>,
    #[serde(alias = "albumName", alias = "album_name")]
    album_name: Option<String>,
    duration: Option<f64>,
    #[serde(alias = "plainLyrics", alias = "plain_lyrics")]
    plain_lyrics: Option<String>,
    #[serde(alias = "syncedLyrics", alias = "synced_lyrics")]
    synced_lyrics: Option<String>,
    instrumental: Option<bool>,
}

fn build_http_client() -> Result<reqwest::blocking::Client, String> {
    reqwest::blocking::Client::builder()
        .user_agent(USER_AGENT)
        .timeout(Duration::from_secs(10))
        .connect_timeout(Duration::from_secs(6))
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))
}

/// Check whether an artist string looks like a record label / YouTube channel rather than a performer.
pub fn is_label_artist(raw: &str) -> bool {
    let lower = raw.trim().to_ascii_lowercase();
    if lower.is_empty() || lower == "unknown artist" {
        return true;
    }
    if lower == "tips" {
        return true;
    }
    const LABELS: &[&str] = &[
        "saregama tamil",
        "saregama music",
        "saregama",
        "think music india",
        "think music",
        "sony music south",
        "sony music india",
        "sony music",
        "t-series tamil",
        "t-series",
        "tseries",
        "sun tv",
        "aditya music",
        "zee music company",
        "zee music",
        "lahari music",
        "junglee music",
        "tips official",
        "tips music",
        "muzik247",
        "divo music",
        "divo",
        "trendmusic",
        "yrf",
        "yash raj",
        "eros now",
        "topic",
        "vevo",
        "warner music",
        "universal music",
        "columbia records",
        "official",
        "music label",
    ];
    LABELS.iter().any(|l| lower.contains(l))
}

/// Split YouTube-style `"Artist - Title | Extra | Channel"` strings into clean `(artist, title)`.
pub fn split_artist_title(raw_artist: &str, raw_title: &str) -> (String, String) {
    // Strip everything after `|` in title (common in Tamil/Indian YouTube releases)
    let before_pipe = raw_title.split('|').next().unwrap_or(raw_title).trim();

    if let Some((left, right)) = before_pipe.split_once(" - ") {
        let l = left.trim();
        let r = right.trim();
        if !l.is_empty() && !r.is_empty() && (is_label_artist(raw_artist) || raw_artist.trim().is_empty()) {
            return (l.to_string(), r.to_string());
        }
        // Even if raw_artist is populated (e.g. "Sia" and title "Sia - Snowman"), strip duplicate artist prefix
        if raw_artist.to_ascii_lowercase().contains(&l.to_ascii_lowercase()) && !r.is_empty() {
            return (raw_artist.trim().to_string(), r.to_string());
        }
    }

    (raw_artist.trim().to_string(), before_pipe.to_string())
}

/// Strip noisy soundtrack, region, language, and YouTube tags so LRCLIB matches accurately.
pub fn sanitize_title(raw: &str) -> String {
    let mut s = raw.split('|').next().unwrap_or(raw).trim().to_string();
    // Remove bracketed / parenthetical metadata tags that frequently break exact LRCLIB matches
    let noise_terms = [
        "from \"",
        "from '",
        "from ",
        "original motion picture",
        "soundtrack",
        "ost",
        "tamil",
        "hindi",
        "telugu",
        "malayalam",
        "kannada",
        "punjabi",
        "bengali",
        "instrumental",
        "official music video",
        "official lyric video",
        "official lyrics video",
        "official audio",
        "official video",
        "full video song",
        "full video",
        "full song",
        "music video",
        "lyric video",
        "lyrics video",
        "video song",
        "audio song",
        "lyrical",
        "promo",
        "teaser",
        "audio",
        "video",
        "8k",
        "4k",
        "hd",
        "hq",
        "remastered",
        "remaster",
        "slowed",
        "reverb",
        "deluxe",
        "bonus",
        "radio edit",
        "album version",
        "feat.",
        "ft.",
        "featuring",
        "version",
        "edit",
        "mix",
    ];

    for (open_ch, close_ch) in [('(', ')'), ('[', ']')] {
        let mut out = String::with_capacity(s.len());
        let mut chars = s.chars().peekable();
        while let Some(c) = chars.next() {
            if c == open_ch {
                let mut inner = String::new();
                let mut found_close = false;
                for ic in chars.by_ref() {
                    if ic == close_ch {
                        found_close = true;
                        break;
                    }
                    inner.push(ic);
                }
                if !found_close {
                    out.push(c);
                    out.push_str(&inner);
                } else {
                    let lower = inner.to_ascii_lowercase();
                    let is_noise = noise_terms.iter().any(|t| lower.contains(t));
                    if !is_noise {
                        out.push(open_ch);
                        out.push_str(&inner);
                        out.push(close_ch);
                    }
                }
            } else {
                out.push(c);
            }
        }
        s = out;
    }

    // Strip trailing dash/en-dash/em-dash noise segments (with or without surrounding spaces)
    for sep in [" - ", " – ", " — ", "- ", " -", "–", "—"] {
        if let Some(pos) = s.rfind(sep) {
            let tail = s[pos + sep.len()..].to_ascii_lowercase();
            if noise_terms.iter().any(|t| tail.contains(t)) {
                s.truncate(pos);
            }
        }
    }

    // Strip bare trailing YouTube suffixes (e.g. "Aura 10/10 Music Video")
    let trailing_phrases = [
        "official music video",
        "official lyric video",
        "official lyrics video",
        "official audio",
        "official video",
        "full video song",
        "full video",
        "full song",
        "music video",
        "lyric video",
        "lyrics video",
        "video song",
        "audio song",
        "remastered",
        "slowed + reverb",
        "slowed & reverb",
        "slowed reverb",
        "promo",
        "teaser",
        "8k",
        "4k",
    ];
    loop {
        let low = s.trim_end().to_ascii_lowercase();
        let mut stripped = false;
        for phrase in trailing_phrases {
            if low.ends_with(phrase) && low.len() > phrase.len() {
                let cut = low.len() - phrase.len();
                let before = s[..cut].trim_end_matches(|c: char| matches!(c, ' ' | '-' | '–' | '—' | ':' | '|'));
                if !before.is_empty() {
                    s = before.to_string();
                    stripped = true;
                    break;
                }
            }
        }
        if !stripped {
            break;
        }
    }

    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn primary_artist(raw: &str) -> String {
    let split = raw
        .split([',', ';', '&', '/'])
        .next()
        .unwrap_or(raw)
        .trim();
    if let Some(pos) = split.to_ascii_lowercase().find(" feat") {
        return split[..pos].trim().to_string();
    }
    split.to_string()
}

/// Resolve lyrics honoring `source_priority` (`local_first`, `embedded_first`, `api_first`)
/// and `allow_online_lrclib`. Always checks SQLite cache first unless `force_refresh` is true.
pub fn resolve_lyrics(
    db: &Database,
    track: &Track,
    force_refresh: bool,
    source_priority: &str,
    allow_online_lrclib: bool,
) -> Result<LyricsResult, String> {
    if !force_refresh {
        if let Some(cached) = db.get_cached_lyrics(track.id)? {
            if cached.source != "none" {
                return Ok(cached);
            }
        }
    }

    let order: [&str; 3] = match source_priority {
        "embedded_first" => ["embedded", "local", "online"],
        "api_first" => ["online", "local", "embedded"],
        _ => ["local", "embedded", "online"],
    };

    for step in order {
        match step {
            "local" => {
                // Prefer rich word-by-word TTML sidecar if present
                if let Some(ttml_path) = sidecar_ttml_path(Path::new(&track.path)) {
                    if ttml_path.is_file() {
                        if let Ok(content) = std::fs::read_to_string(&ttml_path) {
                            let lines = parse_ttml(&content);
                            if !lines.is_empty() {
                                let raw_lrc = serialize_lrc(&lines);
                                let _ = db.save_lyrics_cache(track.id, "local_ttml", &raw_lrc, None, 0);
                                return Ok(LyricsResult {
                                    song_id: track.id,
                                    source: "local_ttml".to_string(),
                                    is_synced: true,
                                    lines,
                                    plain_text: None,
                                    offset_ms: 0,
                                    raw_lrc,
                                });
                            }
                        }
                    }
                }
                if let Some(lrc_path) = sidecar_lrc_path(Path::new(&track.path)) {
                    if lrc_path.is_file() {
                        if let Ok(content) = std::fs::read_to_string(&lrc_path) {
                            let res = build_lyrics_result(track.id, "local_lrc", &content, None, 0);
                            let _ = db.save_lyrics_cache(track.id, &res.source, &content, res.plain_text.as_deref(), 0);
                            return Ok(res);
                        }
                    }
                }
            }
            "embedded" => {
                if let Some(embedded) = read_embedded_lyrics(Path::new(&track.path)) {
                    let is_synced = embedded.contains('[') && embedded.contains(':') && embedded.contains(']');
                    let res = build_lyrics_result(
                        track.id,
                        "embedded",
                        if is_synced { &embedded } else { "" },
                        if is_synced { None } else { Some(&embedded) },
                        0,
                    );
                    let _ = db.save_lyrics_cache(
                        track.id,
                        &res.source,
                        if is_synced { &embedded } else { "" },
                        res.plain_text.as_deref(),
                        0,
                    );
                    return Ok(res);
                }
            }
            "online" if allow_online_lrclib => {
                if let Some(res) = fetch_lrclib(track) {
                    let raw_synced = if res.is_synced && res.source != "instrumental" {
                        serialize_lrc(&res.lines)
                    } else {
                        String::new()
                    };
                    let _ = db.save_lyrics_cache(
                        track.id,
                        &res.source,
                        &raw_synced,
                        res.plain_text.as_deref(),
                        0,
                    );
                    return Ok(res);
                }
            }
            _ => {}
        }
    }

    Ok(LyricsResult {
        song_id: track.id,
        source: "none".to_string(),
        is_synced: false,
        lines: Vec::new(),
        plain_text: None,
        offset_ms: 0,
        raw_lrc: String::new(),
    })
}

pub fn sidecar_lrc_path(audio_path: &Path) -> Option<PathBuf> {
    let parent = audio_path.parent()?;
    let stem = audio_path.file_stem()?.to_str()?;
    Some(parent.join(format!("{stem}.lrc")))
}

pub fn sidecar_ttml_path(audio_path: &Path) -> Option<PathBuf> {
    let parent = audio_path.parent()?;
    let stem = audio_path.file_stem()?.to_str()?;
    Some(parent.join(format!("{stem}.ttml")))
}

pub fn has_sidecar_lrc(audio_path: &Path) -> bool {
    sidecar_lrc_path(audio_path).map(|p| p.is_file()).unwrap_or(false)
}

fn read_embedded_lyrics(audio_path: &Path) -> Option<String> {
    let tagged = Probe::open(audio_path).ok()?.read().ok()?;
    let tag = tagged.primary_tag().or_else(|| tagged.first_tag())?;
    if let Some(s) = tag.get_string(&ItemKey::Lyrics) {
        let trimmed = s.trim();
        if !trimmed.is_empty() {
            return Some(trimmed.to_string());
        }
    }
    None
}

/// Extract the pure core song title from noisy titles/filenames/artists
/// e.g. `01. Vibe Venuma - Anirudh Ravichander | Movie Name (Lyric Video).mp3` -> `Vibe Venuma`
pub fn extract_core_title(raw_title: &str, raw_path: &str, raw_artist: &str) -> String {
    let base = if !raw_title.trim().is_empty() {
        raw_title.trim().to_string()
    } else {
        Path::new(raw_path)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .trim()
            .to_string()
    };

    // Strip audio extension if accidentally present in title tag
    let mut s = base;
    for ext in [".mp3", ".flac", ".wav", ".m4a", ".ogg", ".opus", ".aac", ".alac", ".aiff"] {
        if s.to_ascii_lowercase().ends_with(ext) && s.len() > ext.len() {
            s.truncate(s.len() - ext.len());
            break;
        }
    }

    // Strip leading track numbers like "01. ", "03 - ", "12_"
    let trimmed_start = s.trim_start();
    let num_end = trimmed_start.bytes().take_while(|b| b.is_ascii_digit()).count();
    if num_end > 0 && num_end <= 3 {
        let rest = &trimmed_start[num_end..];
        if let Some(after) = rest
            .strip_prefix(". ")
            .or_else(|| rest.strip_prefix(" - "))
            .or_else(|| rest.strip_prefix("- "))
            .or_else(|| rest.strip_prefix("_"))
        {
            if !after.trim().is_empty() {
                s = after.trim().to_string();
            }
        }
    }

    // Strip everything after `|` or `//`
    s = s.split('|').next().unwrap_or(&s).to_string();
    s = s.split("//").next().unwrap_or(&s).trim().to_string();

    // Strip bracketed/parenthetical noise & ft./feat.
    s = sanitize_title(&s);
    if let Some(pos) = s.to_ascii_lowercase().find(" ft.") {
        s.truncate(pos);
    }
    if let Some(pos) = s.to_ascii_lowercase().find(" feat.") {
        s.truncate(pos);
    }

    // Strip embedded artist/composer/label segments separated by ` - `, ` – `, ` — `, or `: `
    let artist_lower = raw_artist.trim().to_ascii_lowercase();
    let known_composers_labels = [
        "anirudh", "a.r. rahman", "ar rahman", "yuvan", "harris jayaraj", "ilaiyaraaja",
        "thaman", "devi sri prasad", "santhosh narayanan", "gv prakash", "arijit singh",
        "pritam", "vishal", "shankar", "think music", "t-series", "sony music", "sun tv",
        "aditya music", "zee music", "saregama", "lahari", "yrf", "tips", "divo", "vevo",
    ];
    for sep in [" - ", " – ", " — ", ": "] {
        if let Some((left, right)) = s.split_once(sep) {
            let l = left.trim();
            let r = right.trim();
            let ll = l.to_ascii_lowercase();
            let rl = r.to_ascii_lowercase();
            let l_is_noise = is_label_artist(l)
                || (!artist_lower.is_empty() && (artist_lower.contains(&ll) || ll.contains(&artist_lower)))
                || known_composers_labels.iter().any(|k| ll.contains(k));
            let r_is_noise = is_label_artist(r)
                || (!artist_lower.is_empty() && (artist_lower.contains(&rl) || rl.contains(&artist_lower)))
                || known_composers_labels.iter().any(|k| rl.contains(k));
            if l_is_noise && !r.is_empty() {
                s = r.to_string();
            } else if r_is_noise && !l.is_empty() {
                s = l.to_string();
            } else if !r.is_empty() && l.len() > 2 && r.len() > 2 {
                // Keep shorter cleaner phrase when left looks like Artist - Title
                if l.split_whitespace().count() <= 3 && r.split_whitespace().count() <= 5 {
                    s = r.to_string();
                }
            }
        }
    }

    s.trim_matches(|c: char| matches!(c, '-' | '–' | '—' | ':' | '"' | '\''))
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn title_similarity(a: &str, b: &str) -> f64 {
    let norm = |s: &str| -> String {
        s.to_ascii_lowercase()
            .chars()
            .filter(|c| c.is_alphanumeric() || c.is_whitespace())
            .collect::<String>()
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ")
    };
    let na = norm(a);
    let nb = norm(b);
    if na.is_empty() || nb.is_empty() {
        return 0.0;
    }
    if na == nb {
        return 1.0;
    }
    if nb.contains(&na) || na.contains(&nb) {
        return 0.85;
    }
    let ta: std::collections::HashSet<&str> = na.split_whitespace().collect();
    let tb: std::collections::HashSet<&str> = nb.split_whitespace().collect();
    let inter = ta.intersection(&tb).count() as f64;
    let union = ta.union(&tb).count().max(1) as f64;
    inter / union
}

/// Safe `.lrc` import validator (`LyricsImportSecurity` port): rejects binary/oversized/malformed files.
pub fn validate_lrc_import(content: &str) -> Result<usize, String> {
    if content.len() > 512 * 1024 {
        return Err("LRC file exceeds 512 KB safety limit.".into());
    }
    if content.bytes().any(|b| b == 0) {
        return Err("File appears to be binary, not a valid UTF-8 .lrc text file.".into());
    }
    let lines = parse_lrc(content);
    if lines.is_empty() && content.trim().is_empty() {
        return Err("LRC file is empty.".into());
    }
    Ok(lines.len())
}

fn fetch_lrclib(track: &Track) -> Option<LyricsResult> {
    let client = build_http_client().ok()?;
    let dur_secs = (track.duration_ms / 1000).max(1) as f64;
    let core_title = extract_core_title(&track.title, &track.path, &track.artist);
    let (split_artist, _) = split_artist_title(&track.artist, &track.title);
    let clean_artist = if is_label_artist(&split_artist) {
        String::new()
    } else {
        primary_artist(&split_artist)
    };

    let mut all_candidates: Vec<LrcLibResponse> = Vec::new();

    // Pass 1: track_name + artist_name (ignoring record labels)
    if !core_title.is_empty() && !clean_artist.is_empty() {
        if let Ok(resp) = client
            .get("https://lrclib.net/api/search")
            .query(&[("track_name", core_title.as_str()), ("artist_name", clean_artist.as_str())])
            .send()
        {
            if resp.status().is_success() {
                if let Ok(items) = resp.json::<Vec<LrcLibResponse>>() {
                    all_candidates.extend(items);
                }
            }
        }
    }

    // Pass 2 (Title-Only Fallback — crucial for YouTube/Tamil/soundtrack rips!)
    let has_confident_synced = all_candidates.iter().any(|c| {
        let synced = c.synced_lyrics.as_deref().map(|s| !s.trim().is_empty()).unwrap_or(false);
        let diff = c.duration.map(|d| (d - dur_secs).abs()).unwrap_or(99.0);
        synced && diff <= 5.0
    });

    if !has_confident_synced && !core_title.is_empty() {
        for (k, v) in [("track_name", core_title.as_str()), ("q", core_title.as_str())] {
            if let Ok(resp) = client
                .get("https://lrclib.net/api/search")
                .query(&[(k, v)])
                .send()
            {
                if resp.status().is_success() {
                    if let Ok(items) = resp.json::<Vec<LrcLibResponse>>() {
                        all_candidates.extend(items);
                    }
                }
            }
        }
    }

    // Pass 3: Score every candidate strictly (synced bonus + duration closeness + title similarity)
    let best = all_candidates
        .into_iter()
        .filter(|i| {
            i.instrumental.unwrap_or(false)
                || i.synced_lyrics.as_deref().map(|s| !s.trim().is_empty()).unwrap_or(false)
                || i.plain_lyrics.as_deref().map(|s| !s.trim().is_empty()).unwrap_or(false)
        })
        .filter_map(|i| {
            let dur_diff = i.duration.map(|d| (d - dur_secs).abs()).unwrap_or(15.0);
            // Reject wildly wrong durations (> 25s off) so random wrong songs are never auto-applied!
            if dur_secs > 30.0 && dur_diff > 25.0 {
                return None;
            }
            let cand_title = i.track_name.as_deref().unwrap_or("");
            let sim = title_similarity(&core_title, cand_title);
            if sim < 0.3 && dur_diff > 6.0 {
                return None;
            }
            let has_synced = i.synced_lyrics.as_deref().map(|s| !s.trim().is_empty()).unwrap_or(false);
            let mut score = sim * 60.0;
            if has_synced {
                score += 50.0;
            } else if i.instrumental.unwrap_or(false) {
                score += 10.0;
            }
            if dur_diff <= 3.0 {
                score += 45.0;
            } else if dur_diff <= 8.0 {
                score += 25.0;
            } else {
                score -= dur_diff;
            }
            if !clean_artist.is_empty() {
                let ca = i.artist_name.as_deref().unwrap_or("").to_ascii_lowercase();
                if ca.contains(&clean_artist.to_ascii_lowercase()) {
                    score += 18.0;
                }
            }
            Some((score, i))
        })
        .max_by(|a, b| a.0.partial_cmp(&b.0).unwrap_or(std::cmp::Ordering::Equal))
        .map(|(_, i)| i);

    best.and_then(|item| lrclib_to_result(track.id, item))
}

pub fn search_online(query: &str) -> Result<Vec<LyricsSearchCandidate>, String> {
    let q = query.trim();
    if q.is_empty() {
        return Ok(Vec::new());
    }
    let client = build_http_client()?;

    let resp = client
        .get("https://lrclib.net/api/search")
        .query(&[("q", q)])
        .send()
        .map_err(|e| format!("Network error reaching LRCLIB: {e}"))?;

    let status = resp.status();
    if !status.is_success() {
        return Err(format!("LRCLIB returned HTTP {status}"));
    }

    let items: Vec<LrcLibResponse> = resp
        .json()
        .map_err(|e| format!("Could not parse LRCLIB response: {e}"))?;

    Ok(items
        .into_iter()
        .take(25)
        .map(|i| {
            let is_inst = i.instrumental.unwrap_or(false);
            let has_synced = i
                .synced_lyrics
                .as_deref()
                .map(|s| !s.trim().is_empty())
                .unwrap_or(false);
            LyricsSearchCandidate {
                id: i.id.unwrap_or(0),
                track_name: i.track_name.unwrap_or_else(|| "Unknown Track".into()),
                artist_name: i.artist_name.unwrap_or_else(|| "Unknown Artist".into()),
                album_name: i.album_name.unwrap_or_default(),
                duration_ms: (i.duration.unwrap_or(0.0) * 1000.0) as u64,
                has_synced,
                is_instrumental: is_inst,
                synced_lyrics: i.synced_lyrics,
                plain_lyrics: i.plain_lyrics,
            }
        })
        .collect())
}

fn lrclib_to_result(song_id: i64, item: LrcLibResponse) -> Option<LyricsResult> {
    if item.instrumental.unwrap_or(false) {
        return Some(LyricsResult {
            song_id,
            source: "instrumental".to_string(),
            is_synced: true,
            lines: vec![LyricLine {
                time_ms: 0,
                text: "Instrumental track".to_string(),
                is_instrumental: true,
                translation: None,
                romanization: None,
                words: Vec::new(),
            }],
            plain_text: None,
            offset_ms: 0,
            raw_lrc: "[00:00.00] ♪ Instrumental ♪".to_string(),
        });
    }
    let synced = item.synced_lyrics.as_deref().unwrap_or("").trim();
    let plain = item
        .plain_lyrics
        .as_deref()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty());
    if synced.is_empty() && plain.is_none() {
        return None;
    }
    Some(build_lyrics_result(song_id, "lrclib", synced, plain, 0))
}

pub fn build_lyrics_result(
    song_id: i64,
    source: &str,
    raw_lrc: &str,
    plain_text: Option<&str>,
    offset_ms: i64,
) -> LyricsResult {
    let lines = parse_lrc(raw_lrc);
    let is_synced = !lines.is_empty();
    LyricsResult {
        song_id,
        source: source.to_string(),
        is_synced,
        lines,
        plain_text: plain_text.map(|s| s.to_string()),
        offset_ms,
        raw_lrc: raw_lrc.to_string(),
    }
}

pub fn parse_lrc(raw: &str) -> Vec<LyricLine> {
    let mut lines = Vec::new();
    for line in raw.lines() {
        let trimmed = line.trim();
        if !trimmed.starts_with('[') {
            continue;
        }
        let mut rest = trimmed;
        let mut timestamps = Vec::new();
        while rest.starts_with('[') {
            let Some(close) = rest.find(']') else { break };
            let tag = &rest[1..close];
            if let Some(ms) = parse_timestamp(tag) {
                timestamps.push(ms);
                rest = &rest[close + 1..];
            } else {
                timestamps.clear();
                break;
            }
        }
        if timestamps.is_empty() {
            continue;
        }
        let cleaned = strip_word_tags(rest.trim());
        let is_inst = cleaned.is_empty()
            || cleaned == "♪"
            || cleaned.eq_ignore_ascii_case("instrumental")
            || cleaned.eq_ignore_ascii_case("instrumental track")
            || cleaned.contains("♪ Instrumental");
        let text = if is_inst && cleaned.is_empty() {
            "♪".to_string()
        } else {
            cleaned
        };
        for ts in timestamps {
            lines.push(LyricLine {
                time_ms: ts,
                text: text.clone(),
                is_instrumental: is_inst,
                translation: None,
                romanization: None,
                words: Vec::new(),
            });
        }
    }
    lines.sort_by_key(|l| l.time_ms);
    lines
}

/// Lightweight zero-dependency TTML parser supporting line timing (`<p begin="...">`),
/// word-by-word `<span begin="..." end="...">word</span>`, and translation/romanization spans.
pub fn parse_ttml(xml: &str) -> Vec<LyricLine> {
    let mut lines = Vec::new();
    let mut cursor = xml;
    while let Some(p_start) = cursor.find("<p ") {
        let after_p = &cursor[p_start + 3..];
        let Some(gt) = after_p.find('>') else { break };
        let p_attrs = &after_p[..gt];
        let body_start = &after_p[gt + 1..];
        let Some(p_end) = body_start.find("</p>") else { break };
        let body = &body_start[..p_end];
        cursor = &body_start[p_end + 4..];

        let Some(time_ms) = extract_xml_attr(p_attrs, "begin").and_then(parse_ttml_time) else {
            continue;
        };

        let mut words = Vec::new();
        let mut translation: Option<String> = None;
        let mut romanization: Option<String> = None;
        let mut text_joined = String::new();

        let mut sc = body;
        while let Some(s_start) = sc.find("<span") {
            let raw_before = &sc[..s_start];
            let has_ws = raw_before.chars().any(|c| c.is_whitespace());
            let before = unescape_xml(strip_xml_tags(raw_before).trim());
            if !before.is_empty() {
                if !text_joined.is_empty() && !text_joined.ends_with(' ') {
                    text_joined.push(' ');
                }
                text_joined.push_str(&before);
                if raw_before.ends_with(|c: char| c.is_whitespace()) {
                    text_joined.push(' ');
                }
            } else if has_ws && !text_joined.is_empty() && !text_joined.ends_with(' ') {
                text_joined.push(' ');
            }
            let after_s = &sc[s_start + 5..];
            let Some(s_gt) = after_s.find('>') else { break };
            let s_attrs = &after_s[..s_gt];
            let s_body_start = &after_s[s_gt + 1..];
            let Some(s_end) = s_body_start.find("</span>") else { break };
            let raw_span = strip_xml_tags(&s_body_start[..s_end]);
            let s_text = unescape_xml(raw_span.trim());
            let trailing_ws = raw_span.ends_with(|c: char| c.is_whitespace());
            sc = &s_body_start[s_end + 7..];

            let role = extract_xml_attr(s_attrs, "ttm:role")
                .or_else(|| extract_xml_attr(s_attrs, "role"))
                .unwrap_or("")
                .to_ascii_lowercase();

            if role.contains("translation") {
                if !s_text.is_empty() {
                    translation = Some(s_text);
                }
            } else if role.contains("roman") {
                if !s_text.is_empty() {
                    romanization = Some(s_text);
                }
            } else if let (Some(b), Some(e)) = (
                extract_xml_attr(s_attrs, "begin").and_then(parse_ttml_time),
                extract_xml_attr(s_attrs, "end").and_then(parse_ttml_time),
            ) {
                if !s_text.is_empty() {
                    let word_text = if trailing_ws {
                        format!("{s_text} ")
                    } else {
                        s_text.clone()
                    };
                    words.push(LyricWord {
                        start_ms: b,
                        end_ms: e.max(b + 20),
                        text: word_text,
                    });
                    text_joined.push_str(&s_text);
                    if trailing_ws && !text_joined.ends_with(' ') {
                        text_joined.push(' ');
                    }
                }
            } else if !s_text.is_empty() {
                text_joined.push_str(&s_text);
                if trailing_ws && !text_joined.ends_with(' ') {
                    text_joined.push(' ');
                }
            }
        }
        let raw_tail = strip_xml_tags(sc);
        let tail = unescape_xml(raw_tail.trim());
        if !tail.is_empty() {
            if raw_tail.starts_with(|c: char| c.is_whitespace())
                && !text_joined.is_empty()
                && !text_joined.ends_with(' ')
            {
                text_joined.push(' ');
            }
            text_joined.push_str(&tail);
        }

        let full_text = text_joined.split_whitespace().collect::<Vec<_>>().join(" ");
        if full_text.is_empty() && words.is_empty() {
            continue;
        }
        lines.push(LyricLine {
            time_ms,
            text: if full_text.is_empty() { "♪".into() } else { full_text },
            is_instrumental: false,
            translation,
            romanization,
            words,
        });
    }
    lines.sort_by_key(|l| l.time_ms);
    lines
}

fn extract_xml_attr<'a>(attrs: &'a str, key: &str) -> Option<&'a str> {
    let needle = format!("{key}=\"");
    if let Some(pos) = attrs.find(&needle) {
        let rest = &attrs[pos + needle.len()..];
        return rest.find('"').map(|end| &rest[..end]);
    }
    let needle_sq = format!("{key}='");
    if let Some(pos) = attrs.find(&needle_sq) {
        let rest = &attrs[pos + needle_sq.len()..];
        return rest.find('\'').map(|end| &rest[..end]);
    }
    None
}

fn parse_ttml_time(raw: &str) -> Option<u64> {
    let s = raw.trim();
    if let Some(stripped) = s.strip_suffix("ms") {
        return stripped.trim().parse::<f64>().ok().map(|v| v.max(0.0) as u64);
    }
    if let Some(stripped) = s.strip_suffix('s') {
        return stripped.trim().parse::<f64>().ok().map(|v| (v.max(0.0) * 1000.0) as u64);
    }
    let parts: Vec<&str> = s.split(':').collect();
    match parts.len() {
        3 => {
            let h = parts[0].parse::<f64>().ok()?;
            let m = parts[1].parse::<f64>().ok()?;
            let sec = parts[2].parse::<f64>().ok()?;
            Some(((h * 3600.0 + m * 60.0 + sec) * 1000.0).max(0.0) as u64)
        }
        2 => {
            let m = parts[0].parse::<f64>().ok()?;
            let sec = parts[1].parse::<f64>().ok()?;
            Some(((m * 60.0 + sec) * 1000.0).max(0.0) as u64)
        }
        1 => parts[0].parse::<f64>().ok().map(|v| (v.max(0.0) * 1000.0) as u64),
        _ => None,
    }
}

fn strip_xml_tags(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut in_tag = false;
    for ch in s.chars() {
        if ch == '<' {
            in_tag = true;
        } else if ch == '>' && in_tag {
            in_tag = false;
        } else if !in_tag {
            out.push(ch);
        }
    }
    out
}

fn unescape_xml(s: &str) -> String {
    s.replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&apos;", "'")
}

fn parse_timestamp(tag: &str) -> Option<u64> {
    let (min_s, sec_s) = tag.split_once(':')?;
    let mins = min_s.trim().parse::<u64>().ok()?;
    let (secs_part, frac_part) = match sec_s.split_once('.').or_else(|| sec_s.split_once(':')) {
        Some((s, f)) => (s, f),
        None => (sec_s, "0"),
    };
    let secs = secs_part.trim().parse::<u64>().ok()?;
    let frac_ms = match frac_part.len() {
        0 => 0,
        1 => frac_part.parse::<u64>().ok()? * 100,
        2 => frac_part.parse::<u64>().ok()? * 10,
        _ => frac_part[..3].parse::<u64>().ok()?,
    };
    Some(mins * 60_000 + secs * 1000 + frac_ms)
}

fn strip_word_tags(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut in_tag = false;
    for ch in s.chars() {
        if ch == '<' {
            in_tag = true;
        } else if ch == '>' && in_tag {
            in_tag = false;
        } else if !in_tag {
            out.push(ch);
        }
    }
    out
}

pub fn serialize_lrc(lines: &[LyricLine]) -> String {
    let mut out = String::new();
    for l in lines {
        let mins = l.time_ms / 60_000;
        let secs = (l.time_ms % 60_000) / 1000;
        let centis = (l.time_ms % 1000) / 10;
        let body = if l.is_instrumental && l.text.trim().is_empty() {
            "♪"
        } else {
            l.text.trim()
        };
        out.push_str(&format!("[{:02}:{:02}.{:02}] {}\n", mins, secs, centis, body));
    }
    out
}
