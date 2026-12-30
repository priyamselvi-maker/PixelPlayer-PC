use serde::{Deserialize, Serialize};
use std::time::Duration;

const UA: &str = "PixelPlayer-PC/1.0 (https://github.com/PixelPlayerHQ/PixelPlayer)";

fn http_client(timeout_secs: u64) -> Result<reqwest::blocking::Client, String> {
    reqwest::blocking::Client::builder()
        .user_agent(UA)
        .timeout(Duration::from_secs(timeout_secs))
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))
}

// ---- 11-Provider AI Client ----

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiRequest {
    pub provider: String,
    pub api_key: String,
    pub base_url: String,
    pub model: String,
    pub temperature: f32,
    pub max_tokens: u32,
    pub system_prompt: String,
    pub user_prompt: String,
}

fn default_base_url(provider: &str) -> &'static str {
    match provider {
        "gemini" => "https://generativelanguage.googleapis.com/v1beta",
        "openai" => "https://api.openai.com/v1",
        "anthropic" => "https://api.anthropic.com/v1",
        "groq" => "https://api.groq.com/openai/v1",
        "openrouter" => "https://openrouter.ai/api/v1",
        "ollama" => "http://127.0.0.1:11434/v1",
        "deepseek" => "https://api.deepseek.com/v1",
        "mistral" => "https://api.mistral.ai/v1",
        "cohere" => "https://api.cohere.ai/compatibility/v1",
        "xai" => "https://api.x.ai/v1",
        _ => "http://127.0.0.1:11434/v1",
    }
}

pub fn call_ai_provider(req: &AiRequest) -> Result<String, String> {
    let client = http_client(30)?;
    let base = if req.base_url.trim().is_empty() {
        default_base_url(&req.provider).to_string()
    } else {
        req.base_url.trim().trim_end_matches('/').to_string()
    };

    if req.provider == "gemini" {
        if req.api_key.trim().is_empty() {
            return Err("Gemini API key is required (stored locally only).".into());
        }
        let model = if req.model.trim().is_empty() { "gemini-2.5-flash" } else { req.model.trim() };
        let url = format!("{base}/models/{model}:generateContent?key={}", req.api_key.trim());
        let body = serde_json::json!({
            "system_instruction": { "parts": [{ "text": req.system_prompt }] },
            "contents": [{ "role": "user", "parts": [{ "text": req.user_prompt }] }],
            "generationConfig": {
                "temperature": req.temperature,
                "maxOutputTokens": req.max_tokens.max(64)
            }
        });
        let resp = client.post(url).json(&body).send().map_err(|e| format!("Gemini request failed: {e}"))?;
        let status = resp.status();
        let val: serde_json::Value = resp.json().map_err(|e| format!("Gemini parse error: {e}"))?;
        if !status.is_success() {
            let msg = val.pointer("/error/message").and_then(|v| v.as_str()).unwrap_or("API error");
            return Err(format!("Gemini HTTP {status}: {msg}"));
        }
        let text = val
            .pointer("/candidates/0/content/parts/0/text")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        return Ok(text);
    }

    if req.provider == "anthropic" {
        if req.api_key.trim().is_empty() {
            return Err("Anthropic API key is required.".into());
        }
        let model = if req.model.trim().is_empty() { "claude-3-5-haiku-latest" } else { req.model.trim() };
        let url = format!("{base}/messages");
        let body = serde_json::json!({
            "model": model,
            "max_tokens": req.max_tokens.max(64),
            "temperature": req.temperature,
            "system": req.system_prompt,
            "messages": [{ "role": "user", "content": req.user_prompt }]
        });
        let resp = client
            .post(url)
            .header("x-api-key", req.api_key.trim())
            .header("anthropic-version", "2023-06-01")
            .json(&body)
            .send()
            .map_err(|e| format!("Anthropic request failed: {e}"))?;
        let status = resp.status();
        let val: serde_json::Value = resp.json().map_err(|e| format!("Anthropic parse error: {e}"))?;
        if !status.is_success() {
            let msg = val.pointer("/error/message").and_then(|v| v.as_str()).unwrap_or("API error");
            return Err(format!("Anthropic HTTP {status}: {msg}"));
        }
        return Ok(val
            .pointer("/content/0/text")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string());
    }

    // OpenAI-compatible path (OpenAI, Groq, OpenRouter, Ollama, DeepSeek, Mistral, Cohere, xAI, Custom)
    if req.provider != "ollama" && req.provider != "custom" && req.api_key.trim().is_empty() {
        return Err(format!("API key required for {}.", req.provider));
    }
    let url = format!("{base}/chat/completions");
    let model = if req.model.trim().is_empty() { "gpt-4o-mini" } else { req.model.trim() };
    let body = serde_json::json!({
        "model": model,
        "temperature": req.temperature,
        "max_tokens": req.max_tokens.max(64),
        "messages": [
            { "role": "system", "content": req.system_prompt },
            { "role": "user", "content": req.user_prompt }
        ]
    });
    let mut rb = client.post(url).json(&body);
    if !req.api_key.trim().is_empty() {
        rb = rb.bearer_auth(req.api_key.trim());
    }
    let resp = rb.send().map_err(|e| format!("{} request failed: {e}", req.provider))?;
    let status = resp.status();
    let val: serde_json::Value = resp.json().map_err(|e| format!("Parse error: {e}"))?;
    if !status.is_success() {
        let msg = val.pointer("/error/message").and_then(|v| v.as_str()).unwrap_or("API error");
        return Err(format!("HTTP {status}: {msg}"));
    }
    Ok(val
        .pointer("/choices/0/message/content")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string())
}

// ---- Radio Browser ----

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RadioStation {
    pub uuid: String,
    pub name: String,
    pub stream_url: String,
    pub favicon: String,
    pub country: String,
    pub tags: String,
    pub bitrate: u32,
}

pub fn search_radio_stations(query: &str, tag: &str, country: &str, limit: usize) -> Result<Vec<RadioStation>, String> {
    let client = http_client(10)?;
    let lim = limit.clamp(5, 40).to_string();
    let mut params = vec![("limit", lim.as_str()), ("hidebroken", "true"), ("order", "votes"), ("reverse", "true")];
    if !query.trim().is_empty() {
        params.push(("name", query.trim()));
    }
    if !tag.trim().is_empty() {
        params.push(("tag", tag.trim()));
    }
    if !country.trim().is_empty() {
        params.push(("country", country.trim()));
    }
    let resp = client
        .get("https://de1.api.radio-browser.info/json/stations/search")
        .query(&params)
        .send()
        .map_err(|e| format!("Radio Browser unreachable: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("Radio Browser HTTP {}", resp.status()));
    }
    let arr: Vec<serde_json::Value> = resp.json().map_err(|e| format!("Parse radio response: {e}"))?;
    Ok(arr
        .into_iter()
        .filter_map(|v| {
            let stream_url = v.get("url_resolved").or_else(|| v.get("url"))?.as_str()?.to_string();
            if stream_url.is_empty() {
                return None;
            }
            Some(RadioStation {
                uuid: v.get("stationuuid").and_then(|x| x.as_str()).unwrap_or("").to_string(),
                name: v.get("name").and_then(|x| x.as_str()).unwrap_or("Station").trim().to_string(),
                stream_url,
                favicon: v.get("favicon").and_then(|x| x.as_str()).unwrap_or("").to_string(),
                country: v.get("country").and_then(|x| x.as_str()).unwrap_or("").to_string(),
                tags: v.get("tags").and_then(|x| x.as_str()).unwrap_or("").to_string(),
                bitrate: v.get("bitrate").and_then(|x| x.as_u64()).unwrap_or(0) as u32,
            })
        })
        .collect())
}

// ---- ListenBrainz ----

pub fn listenbrainz_validate(token: &str) -> Result<String, String> {
    if token.trim().is_empty() {
        return Err("Token cannot be empty".into());
    }
    let client = http_client(10)?;
    let resp = client
        .get("https://api.listenbrainz.org/1/validate-token")
        .header("Authorization", format!("Token {}", token.trim()))
        .send()
        .map_err(|e| format!("ListenBrainz unreachable: {e}"))?;
    let val: serde_json::Value = resp.json().map_err(|e| format!("Parse error: {e}"))?;
    if val.get("valid").and_then(|v| v.as_bool()).unwrap_or(false) {
        Ok(val.get("user_name").and_then(|v| v.as_str()).unwrap_or("Connected").to_string())
    } else {
        Err("Invalid ListenBrainz user token".into())
    }
}

pub fn listenbrainz_scrobble(token: &str, artist: &str, title: &str, album: &str, listened_at: i64) -> Result<(), String> {
    if token.trim().is_empty() {
        return Err("No ListenBrainz token".into());
    }
    let client = http_client(10)?;
    let body = serde_json::json!({
        "listen_type": "single",
        "payload": [{
            "listened_at": listened_at,
            "track_metadata": {
                "artist_name": artist,
                "track_name": title,
                "release_name": album
            }
        }]
    });
    let resp = client
        .post("https://api.listenbrainz.org/1/submit-listens")
        .header("Authorization", format!("Token {}", token.trim()))
        .json(&body)
        .send()
        .map_err(|e| format!("Scrobble network error: {e}"))?;
    if resp.status().is_success() {
        Ok(())
    } else {
        Err(format!("ListenBrainz HTTP {}", resp.status()))
    }
}

// ---- Navidrome / Subsonic ----

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerTrackItem {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub duration_ms: u64,
    pub stream_url: String,
}

pub fn subsonic_ping(server_url: &str, username: &str, password: &str) -> Result<String, String> {
    let base = server_url.trim().trim_end_matches('/');
    if base.is_empty() {
        return Err("Server URL required".into());
    }
    let client = http_client(10)?;
    let resp = client
        .get(format!("{base}/rest/ping.view"))
        .query(&[
            ("u", username),
            ("p", password),
            ("v", "1.16.1"),
            ("c", "PixelPlayerPC"),
            ("f", "json"),
        ])
        .send()
        .map_err(|e| format!("Subsonic unreachable: {e}"))?;
    let val: serde_json::Value = resp.json().map_err(|e| format!("Parse error: {e}"))?;
    let status = val.pointer("/subsonic-response/status").and_then(|v| v.as_str()).unwrap_or("failed");
    if status == "ok" {
        let ver = val.pointer("/subsonic-response/serverVersion").and_then(|v| v.as_str()).unwrap_or("OK");
        Ok(format!("Connected ({ver})"))
    } else {
        let msg = val.pointer("/subsonic-response/error/message").and_then(|v| v.as_str()).unwrap_or("Auth failed");
        Err(msg.to_string())
    }
}

pub fn subsonic_search_tracks(
    server_url: &str,
    username: &str,
    password: &str,
    query: &str,
    transcode_format: &str,
    max_bitrate: u32,
) -> Result<Vec<ServerTrackItem>, String> {
    let base = server_url.trim().trim_end_matches('/');
    let client = http_client(12)?;
    let resp = client
        .get(format!("{base}/rest/search3.view"))
        .query(&[
            ("u", username),
            ("p", password),
            ("v", "1.16.1"),
            ("c", "PixelPlayerPC"),
            ("f", "json"),
            ("query", query),
            ("songCount", "30"),
        ])
        .send()
        .map_err(|e| format!("Search failed: {e}"))?;
    let val: serde_json::Value = resp.json().map_err(|e| format!("Parse error: {e}"))?;
    let arr = val
        .pointer("/subsonic-response/searchResult3/song")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();
    let fmt = if transcode_format.is_empty() { "raw" } else { transcode_format };
    Ok(arr
        .into_iter()
        .filter_map(|s| {
            let id = s.get("id")?.as_str()?.to_string();
            let br_param = if max_bitrate > 0 { format!("&maxBitRate={max_bitrate}") } else { String::new() };
            let stream_url = format!("{base}/rest/stream.view?u={username}&p={password}&v=1.16.1&c=PixelPlayerPC&id={id}&format={fmt}{br_param}");
            Some(ServerTrackItem {
                id,
                title: s.get("title").and_then(|v| v.as_str()).unwrap_or("Unknown").to_string(),
                artist: s.get("artist").and_then(|v| v.as_str()).unwrap_or("Unknown").to_string(),
                album: s.get("album").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                duration_ms: s.get("duration").and_then(|v| v.as_u64()).unwrap_or(0) * 1000,
                stream_url,
            })
        })
        .collect())
}

// ---- Jellyfin ----

pub fn jellyfin_ping(server_url: &str, api_key: &str) -> Result<String, String> {
    let base = server_url.trim().trim_end_matches('/');
    if base.is_empty() {
        return Err("Jellyfin URL required".into());
    }
    let client = http_client(10)?;
    let mut rb = client.get(format!("{base}/System/Info/Public"));
    if !api_key.trim().is_empty() {
        rb = rb.header("X-Emby-Token", api_key.trim());
    }
    let resp = rb.send().map_err(|e| format!("Jellyfin unreachable: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("Jellyfin HTTP {}", resp.status()));
    }
    let val: serde_json::Value = resp.json().map_err(|e| format!("Parse error: {e}"))?;
    let name = val.get("ServerName").and_then(|v| v.as_str()).unwrap_or("Jellyfin");
    let ver = val.get("Version").and_then(|v| v.as_str()).unwrap_or("");
    Ok(format!("Connected: {name} {ver}"))
}

// ---- MusicBrainz On-Demand Metadata ----

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MusicBrainzMatch {
    pub title: String,
    pub artist: String,
    pub album: String,
    pub year: Option<i64>,
    pub mbid: String,
}

pub fn musicbrainz_lookup(artist: &str, title: &str) -> Result<Vec<MusicBrainzMatch>, String> {
    let q = format!("recording:\"{}\" AND artist:\"{}\"", title.trim(), artist.trim());
    let client = http_client(10)?;
    let resp = client
        .get("https://musicbrainz.org/ws/2/recording")
        .query(&[("query", q.as_str()), ("fmt", "json"), ("limit", "5")])
        .send()
        .map_err(|e| format!("MusicBrainz unreachable: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("MusicBrainz HTTP {}", resp.status()));
    }
    let val: serde_json::Value = resp.json().map_err(|e| format!("Parse error: {e}"))?;
    let recs = val.get("recordings").and_then(|v| v.as_array()).cloned().unwrap_or_default();
    Ok(recs
        .into_iter()
        .map(|r| {
            let year = r
                .get("first-release-date")
                .and_then(|v| v.as_str())
                .and_then(|s| s.get(0..4))
                .and_then(|y| y.parse::<i64>().ok());
            MusicBrainzMatch {
                title: r.get("title").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                artist: r
                    .pointer("/artist-credit/0/name")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string(),
                album: r
                    .pointer("/releases/0/title")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string(),
                year,
                mbid: r.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string(),
            }
        })
        .collect())
}

// ---- Cloud Download Helper ----

pub fn download_remote_file(url: &str, dest_path: &std::path::Path) -> Result<u64, String> {
    if let Some(parent) = dest_path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let client = http_client(60)?;
    let resp = client.get(url).send().map_err(|e| format!("Download failed: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status()));
    }
    let bytes = resp.bytes().map_err(|e| format!("Read stream: {e}"))?;
    std::fs::write(dest_path, &bytes).map_err(|e| format!("Save file: {e}"))?;
    Ok(bytes.len() as u64)
}
