use crate::lyrics::build_lyrics_result;
use crate::models::{
    AudioBookmark, DbStats, EqAssignment, FolderEntry, LyricsResult, PlaylistSummary, ThemePair,
    Track, TrackTransitionEntry, UserEqPreset,
};
use parking_lot::Mutex;
use rusqlite::{params, Connection, OptionalExtension};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

pub struct Database {
    conn: Mutex<Connection>,
    db_path: PathBuf,
}

fn now_secs() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64
}

impl Database {
    pub fn open(db_path: &Path) -> Result<Self, String> {
        if let Some(parent) = db_path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| format!("create db dir: {e}"))?;
        }
        let conn = Connection::open(db_path).map_err(|e| format!("open sqlite: {e}"))?;
        conn.execute_batch(
            "PRAGMA journal_mode = WAL;
             PRAGMA synchronous = NORMAL;
             PRAGMA busy_timeout = 5000;
             PRAGMA foreign_keys = ON;",
        )
        .map_err(|e| format!("pragma: {e}"))?;
        let db = Self {
            conn: Mutex::new(conn),
            db_path: db_path.to_path_buf(),
        };
        db.init_schema()?;
        Ok(db)
    }

    fn init_schema(&self) -> Result<(), String> {
        let conn = self.conn.lock();
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS songs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                path TEXT NOT NULL UNIQUE,
                title TEXT NOT NULL,
                artist TEXT NOT NULL,
                album_artist TEXT NOT NULL DEFAULT '',
                album TEXT NOT NULL,
                genre TEXT NOT NULL DEFAULT '',
                year INTEGER,
                track_no INTEGER,
                disc_no INTEGER,
                duration_ms INTEGER NOT NULL DEFAULT 0,
                bitrate INTEGER,
                sample_rate INTEGER,
                bit_depth INTEGER,
                channels INTEGER,
                codec TEXT NOT NULL DEFAULT '',
                file_size INTEGER NOT NULL DEFAULT 0,
                mtime INTEGER NOT NULL DEFAULT 0,
                art_hash TEXT,
                art_version INTEGER NOT NULL DEFAULT 1,
                replay_gain_track REAL,
                replay_gain_album REAL,
                is_favorite INTEGER NOT NULL DEFAULT 0,
                is_explicit INTEGER NOT NULL DEFAULT 0,
                is_hidden INTEGER NOT NULL DEFAULT 0,
                play_count INTEGER NOT NULL DEFAULT 0,
                last_played_at INTEGER,
                date_added INTEGER NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_songs_artist ON songs(artist);
            CREATE INDEX IF NOT EXISTS idx_songs_album ON songs(album);
            CREATE INDEX IF NOT EXISTS idx_songs_title ON songs(title);
            CREATE INDEX IF NOT EXISTS idx_songs_genre ON songs(genre);

            CREATE TABLE IF NOT EXISTS folders (
                path TEXT PRIMARY KEY,
                mode TEXT NOT NULL DEFAULT 'include',
                enabled INTEGER NOT NULL DEFAULT 1
            );

            CREATE TABLE IF NOT EXISTS playlists (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                sort_order INTEGER NOT NULL DEFAULT 0,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS playlist_items (
                playlist_id INTEGER NOT NULL,
                song_id INTEGER NOT NULL,
                position INTEGER NOT NULL,
                PRIMARY KEY (playlist_id, position),
                FOREIGN KEY (playlist_id) REFERENCES playlists(id) ON DELETE CASCADE,
                FOREIGN KEY (song_id) REFERENCES songs(id) ON DELETE CASCADE
            );
            CREATE INDEX IF NOT EXISTS idx_playlist_items_pid ON playlist_items(playlist_id);

            CREATE TABLE IF NOT EXISTS play_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                song_id INTEGER NOT NULL,
                played_at INTEGER NOT NULL,
                FOREIGN KEY (song_id) REFERENCES songs(id) ON DELETE CASCADE
            );
            CREATE INDEX IF NOT EXISTS idx_play_history_at ON play_history(played_at DESC);

            CREATE TABLE IF NOT EXISTS audio_bookmarks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                song_id INTEGER NOT NULL,
                label TEXT NOT NULL DEFAULT '',
                position_ms INTEGER NOT NULL,
                created_at INTEGER NOT NULL,
                FOREIGN KEY (song_id) REFERENCES songs(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS album_art_themes (
                art_hash TEXT NOT NULL,
                palette_style TEXT NOT NULL,
                light_json TEXT NOT NULL,
                dark_json TEXT NOT NULL,
                seed_hex TEXT NOT NULL,
                is_neutral INTEGER NOT NULL DEFAULT 0,
                PRIMARY KEY (art_hash, palette_style)
            );

            CREATE TABLE IF NOT EXISTS lyrics_cache (
                song_id INTEGER PRIMARY KEY,
                source TEXT NOT NULL,
                synced_lrc TEXT NOT NULL DEFAULT '',
                plain_text TEXT,
                offset_ms INTEGER NOT NULL DEFAULT 0,
                updated_at INTEGER NOT NULL,
                FOREIGN KEY (song_id) REFERENCES songs(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS user_eq_presets (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL UNIQUE,
                bands_json TEXT NOT NULL,
                bass_boost_db REAL NOT NULL DEFAULT 0,
                preamp_db REAL NOT NULL DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS waveform_cache (
                song_id INTEGER PRIMARY KEY,
                peaks_json TEXT NOT NULL,
                FOREIGN KEY (song_id) REFERENCES songs(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS track_transitions (
                song_id INTEGER PRIMARY KEY,
                crossfade_secs REAL NOT NULL DEFAULT 0,
                curve TEXT NOT NULL DEFAULT 'equal_power',
                FOREIGN KEY (song_id) REFERENCES songs(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS pinned_eq_presets (
                preset_key TEXT PRIMARY KEY,
                position INTEGER NOT NULL DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS playlist_eq_assignments (
                playlist_id INTEGER PRIMARY KEY,
                preset_name TEXT NOT NULL,
                eq_json TEXT NOT NULL,
                FOREIGN KEY (playlist_id) REFERENCES playlists(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS device_eq_assignments (
                device_name TEXT PRIMARY KEY,
                preset_name TEXT NOT NULL,
                eq_json TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS radio_favorites (
                uuid TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                stream_url TEXT NOT NULL,
                favicon TEXT NOT NULL DEFAULT '',
                country TEXT NOT NULL DEFAULT '',
                tags TEXT NOT NULL DEFAULT '',
                bitrate INTEGER NOT NULL DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS scrobble_queue (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                artist TEXT NOT NULL,
                title TEXT NOT NULL,
                album TEXT NOT NULL DEFAULT '',
                listened_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS mix_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                rules_json TEXT NOT NULL,
                track_count INTEGER NOT NULL DEFAULT 0,
                created_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value_json TEXT NOT NULL
            );",
        )
        .map_err(|e| format!("init schema: {e}"))?;

        let _ = conn.execute("ALTER TABLE songs ADD COLUMN replay_gain_track REAL", []);
        let _ = conn.execute("ALTER TABLE songs ADD COLUMN replay_gain_album REAL", []);
        let _ = conn.execute("ALTER TABLE songs ADD COLUMN is_explicit INTEGER NOT NULL DEFAULT 0", []);
        let _ = conn.execute("ALTER TABLE songs ADD COLUMN is_hidden INTEGER NOT NULL DEFAULT 0", []);
        let _ = conn.execute("ALTER TABLE songs ADD COLUMN art_version INTEGER NOT NULL DEFAULT 1", []);
        let _ = conn.execute("ALTER TABLE songs ADD COLUMN art_source TEXT", []);
        let _ = conn.execute("ALTER TABLE songs ADD COLUMN art_checked_at INTEGER", []);
        let _ = conn.execute("ALTER TABLE playlists ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0", []);
        Ok(())
    }

    // ---- Folders ----

    pub fn add_folder(&self, path: &str, mode: &str) -> Result<(), String> {
        let m = if mode == "exclude" { "exclude" } else { "include" };
        let conn = self.conn.lock();
        conn.execute(
            "INSERT INTO folders (path, mode, enabled) VALUES (?1, ?2, 1)
             ON CONFLICT(path) DO UPDATE SET mode = excluded.mode, enabled = 1",
            params![path, m],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn set_folder_enabled(&self, path: &str, enabled: bool) -> Result<(), String> {
        let conn = self.conn.lock();
        conn.execute(
            "UPDATE folders SET enabled = ?1 WHERE path = ?2",
            params![if enabled { 1 } else { 0 }, path],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn remove_folder(&self, path: &str) -> Result<(), String> {
        let conn = self.conn.lock();
        conn.execute("DELETE FROM folders WHERE path = ?1", params![path])
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn list_folders(&self) -> Result<Vec<FolderEntry>, String> {
        let conn = self.conn.lock();
        let mut stmt = conn
            .prepare("SELECT path, mode, enabled FROM folders ORDER BY mode ASC, LOWER(path) ASC")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |row| {
                Ok(FolderEntry {
                    path: row.get(0)?,
                    mode: row.get(1)?,
                    enabled: row.get::<_, i64>(2)? != 0,
                })
            })
            .map_err(|e| e.to_string())?;
        rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
    }

    // ---- Songs ----

    pub fn existing_song_fingerprints(&self) -> Result<HashMap<String, (i64, i64, u64)>, String> {
        let conn = self.conn.lock();
        let mut stmt = conn
            .prepare("SELECT path, id, mtime, file_size FROM songs")
            .map_err(|e| e.to_string())?;
        let mut map = HashMap::new();
        let rows = stmt
            .query_map([], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, i64>(1)?,
                    row.get::<_, i64>(2)?,
                    row.get::<_, i64>(3)? as u64,
                ))
            })
            .map_err(|e| e.to_string())?;
        for r in rows {
            let (path, id, mtime, size) = r.map_err(|e| e.to_string())?;
            map.insert(path, (id, mtime, size));
        }
        Ok(map)
    }

    pub fn upsert_song(&self, t: &Track) -> Result<bool, String> {
        let conn = self.conn.lock();
        let exists: Option<i64> = conn
            .query_row("SELECT id FROM songs WHERE path = ?1", params![t.path], |r| r.get(0))
            .optional()
            .map_err(|e| e.to_string())?;

        if exists.is_some() {
            // NEVER overwrite a verified official cover back with an embedded YouTube thumbnail on rescan!
            conn.execute(
                "UPDATE songs SET
                    title = ?1, artist = ?2, album_artist = ?3, album = ?4, genre = ?5,
                    year = ?6, track_no = ?7, disc_no = ?8, duration_ms = ?9,
                    bitrate = ?10, sample_rate = ?11, bit_depth = ?12, channels = ?13,
                    codec = ?14, file_size = ?15, mtime = ?16,
                    art_hash = CASE WHEN art_source = 'official' AND art_hash IS NOT NULL THEN art_hash ELSE ?17 END,
                    art_source = CASE WHEN art_source = 'official' THEN art_source ELSE COALESCE(?18, art_source) END,
                    replay_gain_track = ?19, replay_gain_album = ?20, is_explicit = ?21
                 WHERE path = ?22",
                params![
                    t.title, t.artist, t.album_artist, t.album, t.genre, t.year, t.track_no,
                    t.disc_no, t.duration_ms as i64, t.bitrate.map(|v| v as i64),
                    t.sample_rate.map(|v| v as i64), t.bit_depth.map(|v| v as i64),
                    t.channels.map(|v| v as i64), t.codec, t.file_size as i64, t.mtime,
                    t.art_hash, t.art_source, t.replay_gain_track, t.replay_gain_album,
                    if t.is_explicit { 1 } else { 0 }, t.path,
                ],
            )
            .map_err(|e| e.to_string())?;
            Ok(false)
        } else {
            conn.execute(
                "INSERT INTO songs (
                    path, title, artist, album_artist, album, genre, year, track_no, disc_no,
                    duration_ms, bitrate, sample_rate, bit_depth, channels, codec, file_size,
                    mtime, art_hash, art_source, replay_gain_track, replay_gain_album, is_explicit, date_added
                ) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21,?22,?23)",
                params![
                    t.path, t.title, t.artist, t.album_artist, t.album, t.genre, t.year,
                    t.track_no, t.disc_no, t.duration_ms as i64, t.bitrate.map(|v| v as i64),
                    t.sample_rate.map(|v| v as i64), t.bit_depth.map(|v| v as i64),
                    t.channels.map(|v| v as i64), t.codec, t.file_size as i64, t.mtime,
                    t.art_hash, t.art_source, t.replay_gain_track, t.replay_gain_album,
                    if t.is_explicit { 1 } else { 0 }, now_secs(),
                ],
            )
            .map_err(|e| e.to_string())?;
            Ok(true)
        }
    }

    pub fn delete_songs_by_ids(&self, ids: &[i64]) -> Result<usize, String> {
        if ids.is_empty() {
            return Ok(0);
        }
        let mut conn = self.conn.lock();
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        let mut deleted = 0;
        {
            let mut stmt = tx.prepare("DELETE FROM songs WHERE id = ?1").map_err(|e| e.to_string())?;
            for id in ids {
                deleted += stmt.execute(params![id]).map_err(|e| e.to_string())?;
            }
        }
        tx.commit().map_err(|e| e.to_string())?;
        Ok(deleted)
    }

    pub fn list_tracks(&self) -> Result<Vec<Track>, String> {
        let conn = self.conn.lock();
        let mut stmt = conn
            .prepare(
                "SELECT id, path, title, artist, album_artist, album, genre, year, track_no, disc_no,
                        duration_ms, bitrate, sample_rate, bit_depth, channels, codec, file_size,
                        mtime, art_hash, replay_gain_track, replay_gain_album,
                        is_favorite, is_explicit, is_hidden, play_count, last_played_at, date_added,
                        COALESCE(art_version, 1), art_source, art_checked_at
                 FROM songs
                 ORDER BY LOWER(artist) ASC, LOWER(album) ASC, COALESCE(disc_no, 1) ASC, COALESCE(track_no, 9999) ASC, LOWER(title) ASC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt.query_map([], row_to_track).map_err(|e| e.to_string())?;
        rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
    }

    pub fn get_track(&self, id: i64) -> Result<Option<Track>, String> {
        let conn = self.conn.lock();
        conn.query_row(
            "SELECT id, path, title, artist, album_artist, album, genre, year, track_no, disc_no,
                    duration_ms, bitrate, sample_rate, bit_depth, channels, codec, file_size,
                    mtime, art_hash, replay_gain_track, replay_gain_album,
                    is_favorite, is_explicit, is_hidden, play_count, last_played_at, date_added,
                    COALESCE(art_version, 1), art_source, art_checked_at
             FROM songs WHERE id = ?1",
            params![id],
            row_to_track,
        )
        .optional()
        .map_err(|e| e.to_string())
    }

    pub fn set_track_official_art(&self, song_id: i64, art_hash: &str, art_source: &str) -> Result<i64, String> {
        let conn = self.conn.lock();
        let now = now_secs();
        conn.execute(
            "UPDATE songs SET art_hash = ?1, art_source = ?2, art_checked_at = ?3, art_version = COALESCE(art_version, 1) + 1 WHERE id = ?4",
            params![art_hash, art_source, now, song_id],
        )
        .map_err(|e| e.to_string())?;
        conn.query_row("SELECT COALESCE(art_version, 1) FROM songs WHERE id = ?1", params![song_id], |r| r.get(0))
            .map_err(|e| e.to_string())
    }

    pub fn mark_track_art_checked(&self, song_id: i64, art_source: &str) -> Result<(), String> {
        let conn = self.conn.lock();
        conn.execute(
            "UPDATE songs SET art_source = CASE WHEN art_source = 'official' THEN art_source ELSE ?1 END, art_checked_at = ?2 WHERE id = ?3",
            params![art_source, now_secs(), song_id],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn bump_track_art_version(&self, song_id: i64) -> Result<i64, String> {
        let conn = self.conn.lock();
        conn.execute("UPDATE songs SET art_version = COALESCE(art_version, 1) + 1 WHERE id = ?1", params![song_id])
            .map_err(|e| e.to_string())?;
        conn.query_row("SELECT COALESCE(art_version, 1) FROM songs WHERE id = ?1", params![song_id], |r| r.get(0))
            .map_err(|e| e.to_string())
    }

    pub fn toggle_favorite(&self, id: i64) -> Result<bool, String> {
        let conn = self.conn.lock();
        conn.execute(
            "UPDATE songs SET is_favorite = CASE WHEN is_favorite = 1 THEN 0 ELSE 1 END WHERE id = ?1",
            params![id],
        )
        .map_err(|e| e.to_string())?;
        let fav: i64 = conn
            .query_row("SELECT is_favorite FROM songs WHERE id = ?1", params![id], |r| r.get(0))
            .map_err(|e| e.to_string())?;
        Ok(fav != 0)
    }

    pub fn set_songs_hidden(&self, ids: &[i64], hidden: bool) -> Result<(), String> {
        if ids.is_empty() {
            return Ok(());
        }
        let mut conn = self.conn.lock();
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        {
            let mut stmt = tx
                .prepare("UPDATE songs SET is_hidden = ?1 WHERE id = ?2")
                .map_err(|e| e.to_string())?;
            let val = if hidden { 1 } else { 0 };
            for id in ids {
                stmt.execute(params![val, id]).map_err(|e| e.to_string())?;
            }
        }
        tx.commit().map_err(|e| e.to_string())?;
        Ok(())
    }

    /// Record play permanently in `play_history` (never purged) + bump song play_count.
    pub fn record_play(&self, id: i64) -> Result<(), String> {
        let now = now_secs();
        let conn = self.conn.lock();
        conn.execute(
            "UPDATE songs SET play_count = play_count + 1, last_played_at = ?1 WHERE id = ?2",
            params![now, id],
        )
        .map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT INTO play_history (song_id, played_at) VALUES (?1, ?2)",
            params![id, now],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn get_recently_played_ids(&self, limit: usize) -> Result<Vec<i64>, String> {
        let conn = self.conn.lock();
        let mut stmt = conn
            .prepare(
                "SELECT song_id FROM (
                    SELECT song_id, MAX(played_at) AS last_at
                    FROM play_history
                    GROUP BY song_id
                    ORDER BY last_at DESC
                    LIMIT ?1
                )",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![limit as i64], |r| r.get(0))
            .map_err(|e| e.to_string())?;
        rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
    }

    // ---- Bookmarks ----

    pub fn list_bookmarks(&self) -> Result<Vec<AudioBookmark>, String> {
        let conn = self.conn.lock();
        let mut stmt = conn
            .prepare("SELECT id, song_id, label, position_ms, created_at FROM audio_bookmarks ORDER BY created_at DESC")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |row| {
                Ok(AudioBookmark {
                    id: row.get(0)?,
                    song_id: row.get(1)?,
                    label: row.get(2)?,
                    position_ms: row.get::<_, i64>(3)?.max(0) as u64,
                    created_at: row.get(4)?,
                })
            })
            .map_err(|e| e.to_string())?;
        rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
    }

    pub fn add_bookmark(&self, song_id: i64, label: &str, position_ms: u64) -> Result<i64, String> {
        let conn = self.conn.lock();
        conn.execute(
            "INSERT INTO audio_bookmarks (song_id, label, position_ms, created_at) VALUES (?1, ?2, ?3, ?4)",
            params![song_id, label.trim(), position_ms as i64, now_secs()],
        )
        .map_err(|e| e.to_string())?;
        Ok(conn.last_insert_rowid())
    }

    pub fn delete_bookmark(&self, id: i64) -> Result<(), String> {
        let conn = self.conn.lock();
        conn.execute("DELETE FROM audio_bookmarks WHERE id = ?1", params![id])
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    // ---- Playlists ----

    pub fn list_playlists(&self) -> Result<Vec<PlaylistSummary>, String> {
        let conn = self.conn.lock();
        let mut stmt = conn
            .prepare(
                "SELECT p.id, p.name, p.description, p.created_at, p.updated_at,
                        (SELECT COUNT(*) FROM playlist_items pi WHERE pi.playlist_id = p.id) AS song_count,
                        (SELECT s.art_hash FROM playlist_items pi
                         JOIN songs s ON s.id = pi.song_id
                         WHERE pi.playlist_id = p.id AND s.art_hash IS NOT NULL
                         ORDER BY pi.position ASC LIMIT 1) AS cover_art_hash
                 FROM playlists p
                 ORDER BY p.sort_order ASC, p.updated_at DESC, LOWER(p.name) ASC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |row| {
                Ok(PlaylistSummary {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    description: row.get(2)?,
                    created_at: row.get(3)?,
                    updated_at: row.get(4)?,
                    song_count: row.get::<_, i64>(5)?.max(0) as usize,
                    cover_art_hash: row.get(6)?,
                })
            })
            .map_err(|e| e.to_string())?;
        rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
    }

    pub fn create_playlist(&self, name: &str, description: &str, song_ids: &[i64]) -> Result<i64, String> {
        let trimmed = name.trim();
        if trimmed.is_empty() {
            return Err("Playlist name cannot be empty".into());
        }
        let now = now_secs();
        let mut conn = self.conn.lock();
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        tx.execute(
            "INSERT INTO playlists (name, description, created_at, updated_at) VALUES (?1, ?2, ?3, ?4)",
            params![trimmed, description.trim(), now, now],
        )
        .map_err(|e| e.to_string())?;
        let pid = tx.last_insert_rowid();
        if !song_ids.is_empty() {
            let mut stmt = tx
                .prepare("INSERT OR IGNORE INTO playlist_items (playlist_id, song_id, position) VALUES (?1, ?2, ?3)")
                .map_err(|e| e.to_string())?;
            for (idx, sid) in song_ids.iter().enumerate() {
                stmt.execute(params![pid, sid, idx as i64]).map_err(|e| e.to_string())?;
            }
        }
        tx.commit().map_err(|e| e.to_string())?;
        Ok(pid)
    }

    pub fn rename_playlist(&self, id: i64, name: &str, description: Option<&str>) -> Result<(), String> {
        let trimmed = name.trim();
        if trimmed.is_empty() {
            return Err("Playlist name cannot be empty".into());
        }
        let conn = self.conn.lock();
        if let Some(desc) = description {
            conn.execute(
                "UPDATE playlists SET name = ?1, description = ?2, updated_at = ?3 WHERE id = ?4",
                params![trimmed, desc.trim(), now_secs(), id],
            )
            .map_err(|e| e.to_string())?;
        } else {
            conn.execute(
                "UPDATE playlists SET name = ?1, updated_at = ?2 WHERE id = ?3",
                params![trimmed, now_secs(), id],
            )
            .map_err(|e| e.to_string())?;
        }
        Ok(())
    }

    pub fn delete_playlist(&self, id: i64) -> Result<(), String> {
        let conn = self.conn.lock();
        conn.execute("DELETE FROM playlists WHERE id = ?1", params![id])
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn reorder_playlists(&self, ordered_ids: &[i64]) -> Result<(), String> {
        let mut conn = self.conn.lock();
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        {
            let mut stmt = tx
                .prepare("UPDATE playlists SET sort_order = ?1 WHERE id = ?2")
                .map_err(|e| e.to_string())?;
            for (idx, id) in ordered_ids.iter().enumerate() {
                stmt.execute(params![idx as i64, id]).map_err(|e| e.to_string())?;
            }
        }
        tx.commit().map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn merge_playlists(&self, source_ids: &[i64], new_name: &str) -> Result<i64, String> {
        let mut combined = Vec::new();
        let mut seen = std::collections::HashSet::new();
        for &pid in source_ids {
            for sid in self.get_playlist_song_ids(pid)? {
                if seen.insert(sid) {
                    combined.push(sid);
                }
            }
        }
        self.create_playlist(new_name, "Merged playlist", &combined)
    }

    pub fn get_playlist_song_ids(&self, playlist_id: i64) -> Result<Vec<i64>, String> {
        let conn = self.conn.lock();
        let mut stmt = conn
            .prepare("SELECT song_id FROM playlist_items WHERE playlist_id = ?1 ORDER BY position ASC")
            .map_err(|e| e.to_string())?;
        let rows = stmt.query_map(params![playlist_id], |r| r.get(0)).map_err(|e| e.to_string())?;
        rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
    }

    pub fn add_songs_to_playlist(&self, playlist_id: i64, song_ids: &[i64]) -> Result<(), String> {
        if song_ids.is_empty() {
            return Ok(());
        }
        let mut conn = self.conn.lock();
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        let start_pos: i64 = tx
            .query_row(
                "SELECT COALESCE(MAX(position), -1) + 1 FROM playlist_items WHERE playlist_id = ?1",
                params![playlist_id],
                |r| r.get(0),
            )
            .map_err(|e| e.to_string())?;
        {
            let mut stmt = tx
                .prepare("INSERT INTO playlist_items (playlist_id, song_id, position) VALUES (?1, ?2, ?3)")
                .map_err(|e| e.to_string())?;
            for (i, sid) in song_ids.iter().enumerate() {
                stmt.execute(params![playlist_id, sid, start_pos + i as i64]).map_err(|e| e.to_string())?;
            }
        }
        tx.execute(
            "UPDATE playlists SET updated_at = ?1 WHERE id = ?2",
            params![now_secs(), playlist_id],
        )
        .map_err(|e| e.to_string())?;
        tx.commit().map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn replace_playlist_songs(&self, playlist_id: i64, song_ids: &[i64]) -> Result<(), String> {
        let mut conn = self.conn.lock();
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM playlist_items WHERE playlist_id = ?1", params![playlist_id])
            .map_err(|e| e.to_string())?;
        {
            let mut stmt = tx
                .prepare("INSERT INTO playlist_items (playlist_id, song_id, position) VALUES (?1, ?2, ?3)")
                .map_err(|e| e.to_string())?;
            for (i, sid) in song_ids.iter().enumerate() {
                stmt.execute(params![playlist_id, sid, i as i64]).map_err(|e| e.to_string())?;
            }
        }
        tx.execute(
            "UPDATE playlists SET updated_at = ?1 WHERE id = ?2",
            params![now_secs(), playlist_id],
        )
        .map_err(|e| e.to_string())?;
        tx.commit().map_err(|e| e.to_string())?;
        Ok(())
    }

    // ---- Lyrics Cache ----

    pub fn get_cached_lyrics(&self, song_id: i64) -> Result<Option<LyricsResult>, String> {
        let conn = self.conn.lock();
        let row: Option<(String, String, Option<String>, i64)> = conn
            .query_row(
                "SELECT source, synced_lrc, plain_text, offset_ms FROM lyrics_cache WHERE song_id = ?1",
                params![song_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .optional()
            .map_err(|e| e.to_string())?;
        Ok(row.map(|(source, synced_lrc, plain_text, offset_ms)| {
            build_lyrics_result(song_id, &source, &synced_lrc, plain_text.as_deref(), offset_ms)
        }))
    }

    pub fn save_lyrics_cache(
        &self,
        song_id: i64,
        source: &str,
        synced_lrc: &str,
        plain_text: Option<&str>,
        offset_ms: i64,
    ) -> Result<(), String> {
        let conn = self.conn.lock();
        conn.execute(
            "INSERT INTO lyrics_cache (song_id, source, synced_lrc, plain_text, offset_ms, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(song_id) DO UPDATE SET
               source = excluded.source,
               synced_lrc = excluded.synced_lrc,
               plain_text = excluded.plain_text,
               offset_ms = excluded.offset_ms,
               updated_at = excluded.updated_at",
            params![song_id, source, synced_lrc, plain_text, offset_ms, now_secs()],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn clear_lyrics_cache(&self) -> Result<(), String> {
        let conn = self.conn.lock();
        conn.execute("DELETE FROM lyrics_cache", []).map_err(|e| e.to_string())?;
        Ok(())
    }

    // ---- User EQ Presets ----

    pub fn list_user_eq_presets(&self) -> Result<Vec<UserEqPreset>, String> {
        let conn = self.conn.lock();
        let mut stmt = conn
            .prepare("SELECT id, name, bands_json, bass_boost_db, preamp_db FROM user_eq_presets ORDER BY LOWER(name) ASC")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |row| {
                let bands_json: String = row.get(2)?;
                let bands_db: [f64; 10] = serde_json::from_str(&bands_json).unwrap_or([0.0; 10]);
                Ok(UserEqPreset {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    bands_db,
                    bass_boost_db: row.get(3)?,
                    preamp_db: row.get(4)?,
                })
            })
            .map_err(|e| e.to_string())?;
        rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
    }

    pub fn save_user_eq_preset(
        &self,
        name: &str,
        bands_db: [f64; 10],
        bass_boost_db: f64,
        preamp_db: f64,
    ) -> Result<i64, String> {
        let trimmed = name.trim();
        if trimmed.is_empty() {
            return Err("Preset name cannot be empty".into());
        }
        let bands_json = serde_json::to_string(&bands_db).map_err(|e| e.to_string())?;
        let conn = self.conn.lock();
        conn.execute(
            "INSERT INTO user_eq_presets (name, bands_json, bass_boost_db, preamp_db)
             VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(name) DO UPDATE SET
               bands_json = excluded.bands_json,
               bass_boost_db = excluded.bass_boost_db,
               preamp_db = excluded.preamp_db",
            params![trimmed, bands_json, bass_boost_db, preamp_db],
        )
        .map_err(|e| e.to_string())?;
        let id: i64 = conn
            .query_row("SELECT id FROM user_eq_presets WHERE name = ?1", params![trimmed], |r| r.get(0))
            .map_err(|e| e.to_string())?;
        Ok(id)
    }

    pub fn delete_user_eq_preset(&self, id: i64) -> Result<(), String> {
        let conn = self.conn.lock();
        conn.execute("DELETE FROM user_eq_presets WHERE id = ?1", params![id])
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    // ---- Pinned EQ Presets & Per-Playlist / Per-Device Assignments ----

    pub fn list_pinned_eq_presets(&self) -> Result<Vec<String>, String> {
        let conn = self.conn.lock();
        let mut stmt = conn
            .prepare("SELECT preset_key FROM pinned_eq_presets ORDER BY position ASC, preset_key ASC")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| r.get::<_, String>(0))
            .map_err(|e| e.to_string())?;
        rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
    }

    pub fn toggle_pinned_eq_preset(&self, preset_key: &str) -> Result<Vec<String>, String> {
        {
            let conn = self.conn.lock();
            let exists: Option<i64> = conn
                .query_row("SELECT 1 FROM pinned_eq_presets WHERE preset_key = ?1", params![preset_key], |r| r.get(0))
                .optional()
                .map_err(|e| e.to_string())?;
            if exists.is_some() {
                conn.execute("DELETE FROM pinned_eq_presets WHERE preset_key = ?1", params![preset_key])
                    .map_err(|e| e.to_string())?;
            } else {
                let next_pos: i64 = conn
                    .query_row("SELECT COALESCE(MAX(position), -1) + 1 FROM pinned_eq_presets", [], |r| r.get(0))
                    .unwrap_or(0);
                conn.execute(
                    "INSERT INTO pinned_eq_presets (preset_key, position) VALUES (?1, ?2)",
                    params![preset_key, next_pos],
                )
                .map_err(|e| e.to_string())?;
            }
        }
        self.list_pinned_eq_presets()
    }

    pub fn list_playlist_eq_assignments(&self) -> Result<Vec<EqAssignment>, String> {
        let conn = self.conn.lock();
        let mut stmt = conn
            .prepare("SELECT playlist_id, preset_name, eq_json FROM playlist_eq_assignments")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok(EqAssignment {
                    target_id: r.get::<_, i64>(0)?.to_string(),
                    preset_name: r.get(1)?,
                    eq_json: r.get(2)?,
                })
            })
            .map_err(|e| e.to_string())?;
        rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
    }

    pub fn set_playlist_eq_assignment(&self, playlist_id: i64, preset_name: &str, eq_json: &str) -> Result<(), String> {
        let conn = self.conn.lock();
        conn.execute(
            "INSERT INTO playlist_eq_assignments (playlist_id, preset_name, eq_json)
             VALUES (?1, ?2, ?3)
             ON CONFLICT(playlist_id) DO UPDATE SET preset_name = excluded.preset_name, eq_json = excluded.eq_json",
            params![playlist_id, preset_name, eq_json],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn remove_playlist_eq_assignment(&self, playlist_id: i64) -> Result<(), String> {
        let conn = self.conn.lock();
        conn.execute("DELETE FROM playlist_eq_assignments WHERE playlist_id = ?1", params![playlist_id])
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn list_device_eq_assignments(&self) -> Result<Vec<EqAssignment>, String> {
        let conn = self.conn.lock();
        let mut stmt = conn
            .prepare("SELECT device_name, preset_name, eq_json FROM device_eq_assignments ORDER BY LOWER(device_name) ASC")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok(EqAssignment {
                    target_id: r.get(0)?,
                    preset_name: r.get(1)?,
                    eq_json: r.get(2)?,
                })
            })
            .map_err(|e| e.to_string())?;
        rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
    }

    pub fn set_device_eq_assignment(&self, device_name: &str, preset_name: &str, eq_json: &str) -> Result<(), String> {
        let conn = self.conn.lock();
        conn.execute(
            "INSERT INTO device_eq_assignments (device_name, preset_name, eq_json)
             VALUES (?1, ?2, ?3)
             ON CONFLICT(device_name) DO UPDATE SET preset_name = excluded.preset_name, eq_json = excluded.eq_json",
            params![device_name, preset_name, eq_json],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn remove_device_eq_assignment(&self, device_name: &str) -> Result<(), String> {
        let conn = self.conn.lock();
        conn.execute("DELETE FROM device_eq_assignments WHERE device_name = ?1", params![device_name])
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    // ---- Theme Cache & Settings ----

    pub fn get_cached_theme(&self, art_hash: &str, palette_style: &str) -> Result<Option<ThemePair>, String> {
        let conn = self.conn.lock();
        let row: Option<(String, String, String, i64)> = conn
            .query_row(
                "SELECT light_json, dark_json, seed_hex, is_neutral
                 FROM album_art_themes WHERE art_hash = ?1 AND palette_style = ?2",
                params![art_hash, palette_style],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .optional()
            .map_err(|e| e.to_string())?;
        if let Some((light_json, dark_json, seed_hex, is_neutral)) = row {
            let light = serde_json::from_str(&light_json).map_err(|e| e.to_string())?;
            let dark = serde_json::from_str(&dark_json).map_err(|e| e.to_string())?;
            Ok(Some(ThemePair { light, dark, seed_hex, is_neutral: is_neutral != 0 }))
        } else {
            Ok(None)
        }
    }

    pub fn store_theme(&self, art_hash: &str, palette_style: &str, pair: &ThemePair) -> Result<(), String> {
        let light_json = serde_json::to_string(&pair.light).map_err(|e| e.to_string())?;
        let dark_json = serde_json::to_string(&pair.dark).map_err(|e| e.to_string())?;
        let conn = self.conn.lock();
        conn.execute(
            "INSERT INTO album_art_themes (art_hash, palette_style, light_json, dark_json, seed_hex, is_neutral)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(art_hash, palette_style) DO UPDATE SET
               light_json = excluded.light_json,
               dark_json = excluded.dark_json,
               seed_hex = excluded.seed_hex,
               is_neutral = excluded.is_neutral",
            params![art_hash, palette_style, light_json, dark_json, pair.seed_hex, if pair.is_neutral { 1 } else { 0 }],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn get_setting(&self, key: &str) -> Result<Option<String>, String> {
        let conn = self.conn.lock();
        conn.query_row("SELECT value_json FROM settings WHERE key = ?1", params![key], |r| r.get(0))
            .optional()
            .map_err(|e| e.to_string())
    }

    pub fn set_setting(&self, key: &str, value_json: &str) -> Result<(), String> {
        let conn = self.conn.lock();
        conn.execute(
            "INSERT INTO settings (key, value_json) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json",
            params![key, value_json],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    // ---- Maintenance & Diagnostics ----

    pub fn db_stats(&self, art_dir: &Path) -> Result<DbStats, String> {
        let conn = self.conn.lock();
        let count = |q: &str| -> i64 { conn.query_row(q, [], |r| r.get(0)).unwrap_or(0) };
        let db_size_bytes = std::fs::metadata(&self.db_path).map(|m| m.len()).unwrap_or(0);
        let art_cache_bytes = std::fs::read_dir(art_dir)
            .ok()
            .into_iter()
            .flatten()
            .filter_map(|e| e.ok())
            .filter_map(|e| e.metadata().ok())
            .map(|m| m.len())
            .sum();

        Ok(DbStats {
            schema_version: 5,
            songs: count("SELECT COUNT(*) FROM songs"),
            playlists: count("SELECT COUNT(*) FROM playlists"),
            favorites: count("SELECT COUNT(*) FROM songs WHERE is_favorite = 1"),
            lyrics_cached: count("SELECT COUNT(*) FROM lyrics_cache"),
            play_history: count("SELECT COUNT(*) FROM play_history"),
            bookmarks: count("SELECT COUNT(*) FROM audio_bookmarks"),
            db_size_bytes,
            art_cache_bytes,
        })
    }

    pub fn vacuum_db(&self) -> Result<(), String> {
        let conn = self.conn.lock();
        conn.execute_batch("VACUUM;").map_err(|e| e.to_string())
    }

    pub fn reset_settings(&self) -> Result<(), String> {
        let conn = self.conn.lock();
        conn.execute("DELETE FROM settings", []).map_err(|e| e.to_string())?;
        Ok(())
    }

    // ---- Waveforms, Transitions & LUFS ----

    pub fn get_waveform(&self, song_id: i64) -> Result<Option<Vec<f32>>, String> {
        let conn = self.conn.lock();
        let raw: Option<String> = conn
            .query_row("SELECT peaks_json FROM waveform_cache WHERE song_id = ?1", params![song_id], |r| r.get(0))
            .optional()
            .map_err(|e| e.to_string())?;
        Ok(raw.and_then(|s| serde_json::from_str(&s).ok()))
    }

    pub fn save_waveform(&self, song_id: i64, peaks: &[f32]) -> Result<(), String> {
        let json = serde_json::to_string(peaks).map_err(|e| e.to_string())?;
        let conn = self.conn.lock();
        conn.execute(
            "INSERT INTO waveform_cache (song_id, peaks_json) VALUES (?1, ?2)
             ON CONFLICT(song_id) DO UPDATE SET peaks_json = excluded.peaks_json",
            params![song_id, json],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn save_track_transition(&self, song_id: i64, crossfade_secs: f32, curve: &str) -> Result<(), String> {
        let conn = self.conn.lock();
        conn.execute(
            "INSERT INTO track_transitions (song_id, crossfade_secs, curve) VALUES (?1, ?2, ?3)
             ON CONFLICT(song_id) DO UPDATE SET crossfade_secs = excluded.crossfade_secs, curve = excluded.curve",
            params![song_id, crossfade_secs as f64, curve],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn get_track_transition(&self, song_id: i64) -> Result<Option<(f32, String)>, String> {
        let conn = self.conn.lock();
        conn.query_row(
            "SELECT crossfade_secs, curve FROM track_transitions WHERE song_id = ?1",
            params![song_id],
            |r| Ok((r.get::<_, f64>(0)? as f32, r.get::<_, String>(1)?)),
        )
        .optional()
        .map_err(|e| e.to_string())
    }

    pub fn delete_track_transition(&self, song_id: i64) -> Result<(), String> {
        let conn = self.conn.lock();
        conn.execute("DELETE FROM track_transitions WHERE song_id = ?1", params![song_id])
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn list_track_transitions(&self) -> Result<Vec<TrackTransitionEntry>, String> {
        let conn = self.conn.lock();
        let mut stmt = conn
            .prepare("SELECT song_id, crossfade_secs, curve FROM track_transitions ORDER BY song_id ASC")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok(TrackTransitionEntry {
                    song_id: r.get(0)?,
                    crossfade_secs: r.get::<_, f64>(1)? as f32,
                    curve: r.get(2)?,
                })
            })
            .map_err(|e| e.to_string())?;
        rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
    }

    // ---- Listening Stats & Recaps ----

    pub fn compute_stats(&self, cutoff_secs: Option<i64>, range_label: &str) -> Result<crate::stats::ListeningStats, String> {
        use crate::stats::{ListeningStats, RankedItem};
        let conn = self.conn.lock();
        let (total_plays, total_ms, unique_tracks, unique_artists): (i64, i64, i64, i64) = if let Some(cut) = cutoff_secs {
            conn.query_row(
                "SELECT COUNT(*), COALESCE(SUM(s.duration_ms), 0), COUNT(DISTINCT h.song_id), COUNT(DISTINCT s.artist)
                 FROM play_history h JOIN songs s ON s.id = h.song_id
                 WHERE h.played_at >= ?1",
                params![cut],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .unwrap_or((0, 0, 0, 0))
        } else {
            conn.query_row(
                "SELECT COUNT(*), COALESCE(SUM(s.duration_ms), 0), COUNT(DISTINCT h.song_id), COUNT(DISTINCT s.artist)
                 FROM play_history h JOIN songs s ON s.id = h.song_id",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .unwrap_or((0, 0, 0, 0))
        };

        // Compute streak days (consecutive UTC days ending today or yesterday)
        let mut day_stmt = conn
            .prepare("SELECT DISTINCT (played_at / 86400) AS d FROM play_history ORDER BY d DESC LIMIT 365")
            .map_err(|e| e.to_string())?;
        let days: Vec<i64> = day_stmt
            .query_map([], |r| r.get(0))
            .map_err(|e| e.to_string())?
            .filter_map(|r| r.ok())
            .collect();
        let today = now_secs() / 86_400;
        let mut streak = 0i64;
        if let Some(&first) = days.first() {
            if first == today || first == today - 1 {
                let mut expect = first;
                for d in days {
                    if d == expect {
                        streak += 1;
                        expect -= 1;
                    } else if d < expect {
                        break;
                    }
                }
            }
        }

        let cut_val = cutoff_secs.unwrap_or(0);
        let top_tracks: Vec<RankedItem> = {
            let mut stmt = conn
                .prepare(
                    "SELECT s.id, s.title, s.artist, s.art_hash, COUNT(*) AS cnt, COALESCE(SUM(s.duration_ms), 0)
                     FROM play_history h JOIN songs s ON s.id = h.song_id
                     WHERE h.played_at >= ?1
                     GROUP BY s.id ORDER BY cnt DESC LIMIT 12",
                )
                .map_err(|e| e.to_string())?;
            let rows = stmt
                .query_map(params![cut_val], |r| {
                    Ok(RankedItem {
                        id: Some(r.get(0)?),
                        name: r.get(1)?,
                        subtitle: r.get(2)?,
                        art_hash: r.get(3)?,
                        plays: r.get(4)?,
                        total_ms: r.get::<_, i64>(5)?.max(0) as u64,
                    })
                })
                .map_err(|e| e.to_string())?;
            rows.filter_map(|r| r.ok()).collect()
        };

        let top_artists: Vec<RankedItem> = {
            let mut stmt = conn
                .prepare(
                    "SELECT s.artist, COUNT(DISTINCT s.id) AS trks, MAX(s.art_hash), COUNT(*) AS cnt, COALESCE(SUM(s.duration_ms), 0)
                     FROM play_history h JOIN songs s ON s.id = h.song_id
                     WHERE h.played_at >= ?1
                     GROUP BY s.artist ORDER BY cnt DESC LIMIT 10",
                )
                .map_err(|e| e.to_string())?;
            let rows = stmt
                .query_map(params![cut_val], |r| {
                    let trks: i64 = r.get(1)?;
                    Ok(RankedItem {
                        id: None,
                        name: r.get(0)?,
                        subtitle: format!("{trks} tracks"),
                        art_hash: r.get(2)?,
                        plays: r.get(3)?,
                        total_ms: r.get::<_, i64>(4)?.max(0) as u64,
                    })
                })
                .map_err(|e| e.to_string())?;
            rows.filter_map(|r| r.ok()).collect()
        };

        let top_albums: Vec<RankedItem> = {
            let mut stmt = conn
                .prepare(
                    "SELECT s.album, s.artist, MAX(s.art_hash), COUNT(*) AS cnt, COALESCE(SUM(s.duration_ms), 0)
                     FROM play_history h JOIN songs s ON s.id = h.song_id
                     WHERE h.played_at >= ?1
                     GROUP BY s.album, s.artist ORDER BY cnt DESC LIMIT 10",
                )
                .map_err(|e| e.to_string())?;
            let rows = stmt
                .query_map(params![cut_val], |r| {
                    Ok(RankedItem {
                        id: None,
                        name: r.get(0)?,
                        subtitle: r.get(1)?,
                        art_hash: r.get(2)?,
                        plays: r.get(3)?,
                        total_ms: r.get::<_, i64>(4)?.max(0) as u64,
                    })
                })
                .map_err(|e| e.to_string())?;
            rows.filter_map(|r| r.ok()).collect()
        };

        Ok(ListeningStats {
            total_plays,
            total_minutes: (total_ms.max(0) as u64) / 60_000,
            unique_tracks,
            unique_artists,
            streak_days: streak,
            range_label: range_label.to_string(),
            top_tracks,
            top_artists,
            top_albums,
        })
    }

    // ---- Radio Favorites & Offline Scrobble Queue ----

    pub fn list_radio_favorites(&self) -> Result<Vec<crate::integrations::RadioStation>, String> {
        let conn = self.conn.lock();
        let mut stmt = conn
            .prepare("SELECT uuid, name, stream_url, favicon, country, tags, bitrate FROM radio_favorites ORDER BY LOWER(name) ASC")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok(crate::integrations::RadioStation {
                    uuid: r.get(0)?,
                    name: r.get(1)?,
                    stream_url: r.get(2)?,
                    favicon: r.get(3)?,
                    country: r.get(4)?,
                    tags: r.get(5)?,
                    bitrate: r.get::<_, i64>(6)?.max(0) as u32,
                })
            })
            .map_err(|e| e.to_string())?;
        rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
    }

    pub fn toggle_radio_favorite(&self, st: &crate::integrations::RadioStation) -> Result<bool, String> {
        let conn = self.conn.lock();
        let exists: Option<i64> = conn
            .query_row("SELECT 1 FROM radio_favorites WHERE uuid = ?1", params![st.uuid], |r| r.get(0))
            .optional()
            .map_err(|e| e.to_string())?;
        if exists.is_some() {
            conn.execute("DELETE FROM radio_favorites WHERE uuid = ?1", params![st.uuid])
                .map_err(|e| e.to_string())?;
            Ok(false)
        } else {
            conn.execute(
                "INSERT INTO radio_favorites (uuid, name, stream_url, favicon, country, tags, bitrate)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                params![st.uuid, st.name, st.stream_url, st.favicon, st.country, st.tags, st.bitrate as i64],
            )
            .map_err(|e| e.to_string())?;
            Ok(true)
        }
    }

    pub fn enqueue_scrobble(&self, artist: &str, title: &str, album: &str, listened_at: i64) -> Result<(), String> {
        let conn = self.conn.lock();
        conn.execute(
            "INSERT INTO scrobble_queue (artist, title, album, listened_at) VALUES (?1, ?2, ?3, ?4)",
            params![artist, title, album, listened_at],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn list_queued_scrobbles(&self) -> Result<Vec<(i64, String, String, String, i64)>, String> {
        let conn = self.conn.lock();
        let mut stmt = conn
            .prepare("SELECT id, artist, title, album, listened_at FROM scrobble_queue ORDER BY id ASC LIMIT 100")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)))
            .map_err(|e| e.to_string())?;
        rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
    }

    pub fn delete_queued_scrobble(&self, id: i64) -> Result<(), String> {
        let conn = self.conn.lock();
        conn.execute("DELETE FROM scrobble_queue WHERE id = ?1", params![id])
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn update_replay_gain_track(&self, song_id: i64, gain_db: f64) -> Result<(), String> {
        let conn = self.conn.lock();
        conn.execute(
            "UPDATE songs SET replay_gain_track = ?1 WHERE id = ?2",
            params![gain_db, song_id],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn factory_reset(&self) -> Result<(), String> {
        let conn = self.conn.lock();
        conn.execute_batch(
            "DELETE FROM playlist_items;
             DELETE FROM playlists;
             DELETE FROM play_history;
             DELETE FROM audio_bookmarks;
             DELETE FROM lyrics_cache;
             DELETE FROM album_art_themes;
             DELETE FROM user_eq_presets;
             DELETE FROM songs;
             DELETE FROM folders;
             DELETE FROM settings;
             VACUUM;",
        )
        .map_err(|e| e.to_string())
    }
}

fn row_to_track(row: &rusqlite::Row<'_>) -> rusqlite::Result<Track> {
    Ok(Track {
        id: row.get(0)?,
        path: row.get(1)?,
        title: row.get(2)?,
        artist: row.get(3)?,
        album_artist: row.get(4)?,
        album: row.get(5)?,
        genre: row.get(6)?,
        year: row.get(7)?,
        track_no: row.get(8)?,
        disc_no: row.get(9)?,
        duration_ms: row.get::<_, i64>(10)?.max(0) as u64,
        bitrate: row.get::<_, Option<i64>>(11)?.map(|v| v.max(0) as u32),
        sample_rate: row.get::<_, Option<i64>>(12)?.map(|v| v.max(0) as u32),
        bit_depth: row.get::<_, Option<i64>>(13)?.map(|v| v.max(0) as u8),
        channels: row.get::<_, Option<i64>>(14)?.map(|v| v.max(0) as u8),
        codec: row.get(15)?,
        file_size: row.get::<_, i64>(16)?.max(0) as u64,
        mtime: row.get(17)?,
        art_hash: row.get(18)?,
        replay_gain_track: row.get(19)?,
        replay_gain_album: row.get(20)?,
        is_favorite: row.get::<_, i64>(21)? != 0,
        is_explicit: row.get::<_, i64>(22)? != 0,
        is_hidden: row.get::<_, i64>(23)? != 0,
        play_count: row.get(24)?,
        last_played_at: row.get(25)?,
        date_added: row.get(26)?,
        art_version: row.get(27).unwrap_or(1),
        art_source: row.get(28).ok().flatten(),
        art_checked_at: row.get(29).ok().flatten(),
    })
}
