use crate::models::{SmtcControlEvent, Track};
use crate::theme::find_art_file;
use souvlaki::{MediaControlEvent, MediaControls, MediaMetadata, MediaPlayback, MediaPosition, PlatformConfig};
use std::path::Path;
use std::time::Duration;
use tauri::{AppHandle, Emitter};

pub struct SmtcBridge {
    controls: Option<MediaControls>,
}

// Windows SMTC handle is driven exclusively behind a Mutex on AppState
unsafe impl Send for SmtcBridge {}

impl SmtcBridge {
    pub fn init(app: &AppHandle, hwnd_ptr: Option<*mut std::ffi::c_void>) -> Self {
        let config = PlatformConfig {
            dbus_name: "pixelplayer",
            display_name: "PixelPlayer",
            hwnd: hwnd_ptr,
        };

        let mut controls = match MediaControls::new(config) {
            Ok(c) => c,
            Err(e) => {
                eprintln!("SMTC init skipped: {e:?}");
                return Self { controls: None };
            }
        };

        let handle = app.clone();
        if let Err(e) = controls.attach(move |event: MediaControlEvent| {
            let payload = match event {
                MediaControlEvent::Play => SmtcControlEvent {
                    action: "play".into(),
                    position_ms: None,
                },
                MediaControlEvent::Pause => SmtcControlEvent {
                    action: "pause".into(),
                    position_ms: None,
                },
                MediaControlEvent::Toggle => SmtcControlEvent {
                    action: "toggle".into(),
                    position_ms: None,
                },
                MediaControlEvent::Next => SmtcControlEvent {
                    action: "next".into(),
                    position_ms: None,
                },
                MediaControlEvent::Previous => SmtcControlEvent {
                    action: "previous".into(),
                    position_ms: None,
                },
                MediaControlEvent::Stop => SmtcControlEvent {
                    action: "stop".into(),
                    position_ms: None,
                },
                MediaControlEvent::SetPosition(pos) => SmtcControlEvent {
                    action: "seek".into(),
                    position_ms: Some(pos.0.as_millis() as u64),
                },
                _ => return,
            };
            let _ = handle.emit("smtc-control", payload);
        }) {
            eprintln!("SMTC attach skipped: {e:?}");
            return Self { controls: None };
        }

        Self {
            controls: Some(controls),
        }
    }

    pub fn set_metadata(&mut self, track: &Track, art_dir: &Path) {
        let Some(controls) = self.controls.as_mut() else {
            return;
        };
        let cover_url = track
            .art_hash
            .as_deref()
            .and_then(|hash| find_art_file(art_dir, hash))
            .map(|p| {
                // souvlaki Windows SMTC accepts file:/// URI paths for cover art
                let norm = p.to_string_lossy().replace('\\', "/");
                format!("file:///{}", norm.trim_start_matches('/'))
            });

        let _ = controls.set_metadata(MediaMetadata {
            title: Some(&track.title),
            artist: Some(&track.artist),
            album: Some(&track.album),
            duration: Some(Duration::from_millis(track.duration_ms)),
            cover_url: cover_url.as_deref(),
        });
    }

    pub fn set_playback(&mut self, is_playing: bool, position_ms: u64) {
        let Some(controls) = self.controls.as_mut() else {
            return;
        };
        let progress = Some(MediaPosition(Duration::from_millis(position_ms)));
        let state = if is_playing {
            MediaPlayback::Playing { progress }
        } else {
            MediaPlayback::Paused { progress }
        };
        let _ = controls.set_playback(state);
    }

    pub fn set_stopped(&mut self) {
        let Some(controls) = self.controls.as_mut() else {
            return;
        };
        let _ = controls.set_playback(MediaPlayback::Stopped);
    }
}
