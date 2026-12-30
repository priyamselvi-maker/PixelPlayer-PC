use crate::artwork::AutoCoverWorker;
use crate::db::Database;
use crate::scanner;
use notify::{Event, RecommendedWatcher, RecursiveMode, Watcher};
use parking_lot::Mutex;
use std::path::{Path, PathBuf};
use std::sync::mpsc;
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

pub struct LibraryWatcher {
    watcher: Mutex<Option<RecommendedWatcher>>,
    watched_paths: Mutex<Vec<PathBuf>>,
}

impl LibraryWatcher {
    pub fn start(app: AppHandle, db: Arc<Database>, art_dir: PathBuf, cover_worker: Arc<AutoCoverWorker>) -> Self {
        let (tx_trigger, rx_trigger) = mpsc::channel::<()>();

        // Background debounce thread: coalesces bursts of file changes into one scan
        thread::Builder::new()
            .name("pixelplayer-watcher".into())
            .spawn(move || {
                let mut pending_since: Option<Instant> = None;
                loop {
                    let wait = if pending_since.is_some() {
                        Duration::from_millis(300)
                    } else {
                        Duration::from_secs(2)
                    };
                    match rx_trigger.recv_timeout(wait) {
                        Ok(()) => {
                            pending_since = Some(Instant::now());
                        }
                        Err(mpsc::RecvTimeoutError::Timeout) => {}
                        Err(mpsc::RecvTimeoutError::Disconnected) => return,
                    }
                    if let Some(t) = pending_since {
                        if t.elapsed() >= Duration::from_millis(1100) {
                            pending_since = None;
                            if let Ok((res, changed_ids)) = scanner::scan_library_with_ids(&db, &art_dir) {
                                if res.added > 0 || res.updated > 0 || res.removed > 0 {
                                    let _ = app.emit("library-updated", res);
                                }
                                if !changed_ids.is_empty() {
                                    cover_worker.enqueue_batch(&changed_ids);
                                }
                            }
                        }
                    }
                }
            })
            .expect("spawn watcher debounce thread");

        let watcher = notify::recommended_watcher(move |res: Result<Event, notify::Error>| {
            if let Ok(event) = res {
                if event.kind.is_create() || event.kind.is_modify() || event.kind.is_remove() {
                    let _ = tx_trigger.send(());
                }
            }
        })
        .ok();

        Self {
            watcher: Mutex::new(watcher),
            watched_paths: Mutex::new(Vec::new()),
        }
    }

    pub fn sync_folders(&self, db: &Database) {
        let Ok(folders) = db.list_folders() else {
            return;
        };
        let desired: Vec<PathBuf> = folders
            .into_iter()
            .filter(|f| f.enabled && f.mode == "include")
            .map(|f| PathBuf::from(f.path))
            .filter(|p| p.exists())
            .collect();

        let mut watcher_guard = self.watcher.lock();
        let Some(watcher) = watcher_guard.as_mut() else {
            return;
        };
        let mut current = self.watched_paths.lock();

        for old in current.iter() {
            if !desired.contains(old) {
                let _ = watcher.unwatch(Path::new(old));
            }
        }
        for path in &desired {
            if !current.contains(path) {
                let _ = watcher.watch(path, RecursiveMode::Recursive);
            }
        }
        *current = desired;
    }
}
