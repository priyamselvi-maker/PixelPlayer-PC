use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

/// Lightweight Windows Named-Pipe Discord Rich Presence client (zero extra crates!).
/// Opt-in only: stays completely idle unless the user enables Discord Rich Presence.
pub struct DiscordRpc {
    enabled: Arc<AtomicBool>,
}

const DEFAULT_CLIENT_ID: &str = "1340000000000000000";

impl DiscordRpc {
    pub fn new() -> Self {
        Self {
            enabled: Arc::new(AtomicBool::new(false)),
        }
    }

    pub fn set_enabled(&self, on: bool) {
        self.enabled.store(on, Ordering::Relaxed);
    }

    pub fn is_enabled(&self) -> bool {
        self.enabled.load(Ordering::Relaxed)
    }

    pub fn update_activity(&self, title: &str, artist: &str, album: &str, is_playing: bool) {
        if !self.is_enabled() {
            return;
        }
        let title = title.to_string();
        let artist = artist.to_string();
        let album = album.to_string();
        std::thread::spawn(move || {
            #[cfg(target_os = "windows")]
            {
                use std::fs::OpenOptions;
                use std::io::Write;
                let mut pipe = None;
                for i in 0..10 {
                    if let Ok(f) = OpenOptions::new().read(true).write(true).open(format!(r"\\.\pipe\discord-ipc-{i}")) {
                        pipe = Some(f);
                        break;
                    }
                }
                let Some(mut f) = pipe else { return };
                let send_frame = |file: &mut std::fs::File, op: u32, payload: &str| {
                    let bytes = payload.as_bytes();
                    let mut buf = Vec::with_capacity(8 + bytes.len());
                    buf.extend_from_slice(&op.to_le_bytes());
                    buf.extend_from_slice(&(bytes.len() as u32).to_le_bytes());
                    buf.extend_from_slice(bytes);
                    let _ = file.write_all(&buf);
                    let _ = file.flush();
                };
                let hs = serde_json::json!({ "v": 1, "client_id": DEFAULT_CLIENT_ID }).to_string();
                send_frame(&mut f, 0, &hs);
                let state = if is_playing {
                    format!("by {artist}")
                } else {
                    format!("Paused · {artist}")
                };
                let act = serde_json::json!({
                    "cmd": "SET_ACTIVITY",
                    "args": {
                        "pid": std::process::id(),
                        "activity": {
                            "type": 2,
                            "details": title,
                            "state": state,
                            "assets": { "large_text": album }
                        }
                    },
                    "nonce": "pp-rpc"
                })
                .to_string();
                send_frame(&mut f, 1, &act);
            }
            #[cfg(not(target_os = "windows"))]
            let _ = (title, artist, album, is_playing);
        });
    }
}
