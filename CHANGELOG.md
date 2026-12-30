# Changelog

All notable changes to **PixelPlayer PC** will be documented in this file.

## [1.2.0] — 2026-12-30

### Added & Upgraded
- **Switchable Now Playing Layouts (`Immersive` & `Classic` Split):** Toggle between the seamless floating `Immersive` cover + ambient lyrics view and the new `Classic` desktop split card (warm tonal hero card with cover, wavy seekbar, centered format pill, weighted 3-pill transport, vertical M3E volume slider, synced Lyrics below, and persistent docked `Next Up` Queue panel on the right).
- **Fullscreen Backdrop Modes (`Ambient` / `Split` / `Plain`):** Cycle Now Playing backdrop treatments with 1 click from the header or **Settings → Appearance**.
- **Full Desktop Keyboard Shortcuts + Cheatsheet (`Ctrl+/` or `F1`):** Complete hotkeys (`Space`, `Ctrl+→`/`←`, `→`/`←` ±5s, `Ctrl+↑`/`↓` ±5% volume, `M`, `Ctrl+S`, `Ctrl+R`, `L`, `Ctrl+K`, `Ctrl+Q`/`Alt+Q`, `Alt+←`/`→`, `Ctrl+Shift+M`, `F11`, `Esc`) with an in-app M3E cheatsheet dialog.
- **Navigation History & Quick Access Sidebar:** Browser-style Back/Forward arrows in the TitleBar plus one-click `Quick Access` links (`Liked`, `Albums`, `Artists`, `Playlists`, `Folders`) in the expanded sidebar.
- **Custom M3E Right-Click Track Context Menu & Scroll Restoration:** Right-click any track row for Play, Play Next, Add to Queue, Favorite, Add to Playlist, Edit Tags & Cover, Fetch Official Cover, Track Transition, and **Show in File Explorer** (`explorer /select,`), with per-tab scroll-position memory in Library and Search.
- **Docked Bar Mini Player, Mini-Widget Lyrics & Home Polish:** Docked Bar mode adds Shuffle, Repeat, Mini-Widget toggle, and M3E Volume slider; floating Mini-Widget adds a live synced lyric line toggle; **Home → `DAILY MIX`** adds a vibrant HCT gradient header band with the Shuffle button nestled beside **Your Mix**.
- **Rust Panic Hook & Crash Reports:** Automatic JSON crash logs written to `%APPDATA%\PixelPlayer\crash_reports\` (auto-pruned to 20) with viewer, copy, and clear controls in **Settings → Developer Options**.
- **Live GitHub Contributors & Attribution:** Cached, offline-safe contributors row inside **Settings → About**, crediting `PixelPlayerHQ/PixelPlayer` (`@theovilardo`, `@lostf1sh`) and respectful GPL-3.0 desktop layout credit to `adlifarizi/PixelPlayerDesktop`.
- **TTML Word-Sync & Marquee Polish:** Preserves exact whitespace between TTML syllable/word spans and keeps resting long track titles aligned sharply at `0%`.
- **Rust-First Discovery & SEO:** Added `.gitattributes` so GitHub Linguist accurately highlights Rust, Rust-first `README.md` and landing page copy, `SoftwareApplication` + `FAQPage` JSON-LD structured data, and refreshed `v1.2.0` social preview banner.

## [1.1.0] — 2026-12-30

### Added & Fixed
- **Canonical Persistent Local Storage (`%APPDATA%\PixelPlayer`):** Unified data folder shared identically across the installed app, portable `.exe`, and all future updates, with safe one-time migration from legacy `com.pixelplayer.pc` directories and crash-safe atomic `settings.json` mirroring alongside SQLite.
- **Rust-Authoritative Startup Hydration:** Added `load_all_persisted_state()` and a strict `hydrated` write guard so default frontend values can never overwrite saved folders, playlists, or preferences on cold boot. Setup never reappears once completed or once a music folder exists.
- **Windows DPAPI Encrypted Secret Vault (`vault.bin`):** Stores all 11 AI Provider API keys, ListenBrainz token, and Navidrome/Subsonic/Jellyfin credentials encrypted via Windows `CryptProtectData`/`CryptUnprotectData` bound to your Windows user account—never plaintext JSON or `localStorage`. Settings UI shows masked previews (`••••••••1234`) with Save/Replace/Clear controls.
- **Automatic Desktop Shortcut & In-Place Upgrades (NSIS):** `PixelPlayer-1.1.0-x64-Setup.exe` now automatically creates `PixelPlayer.lnk` on the Desktop and Start Menu, closes any running instance before upgrading, and preserves `%APPDATA%\PixelPlayer` completely untouched.
- **Built-In GitHub Auto-Updater:** Checks `priyamselvi-maker/PixelPlayer-PC` Releases automatically on launch (toggleable in **Settings → About**), shows an expressive M3E update dialog with release notes, downloads the latest NSIS installer with live progress, strictly verifies its **SHA-256 checksum** against `SHA256SUMS.txt`, and upgrades cleanly in place.

## [1.0.0] — 2026-12-30

Initial public release of **PixelPlayer PC** — a native Windows 10/11 desktop port of Android [PixelPlayer](https://github.com/PixelPlayerHQ/PixelPlayer) built with Rust, Tauri v2, and Material 3 Expressive.

### Highlights

#### Pure-Rust Audiophile Audio & DSP Engine
- Lossless & lossy decoding via **Symphonia** + pure-Rust **Opus** decoder (`FLAC`, `MP3`, `WAV`, `M4A/AAC`, `ALAC`, `OGG Vorbis`, `OPUS`, `AIFF`) outputting over **CPAL / WASAPI**.
- **Monotonic `playback_epoch` & command coalescing** so rapid `Next`/`Prev` skipping immediately drops stale intermediate loads and starts strictly at `0:00` with zero audio bleed.
- Sample-accurate **gapless playback**, configurable **equal-power / linear / smooth-S crossfade** (auto-clamped for short tracks), and independent **Play / Pause micro-fades** (`< 80 ms` instant pause with zero ring-buffer bleed).
- Zero-allocation `f64` **10-band Graphic EQ**, **16-band Parametric EQ** (interactive frequency-response SVG graph with Peak, Shelf, and Pass filters), **8,850 bundled AutoEq profiles**, **Crossfeed**, **Night Mode Compressor**, **Loudness Enhancer**, **Stereo Virtualizer**, **Stereo Balance**, and soft limiter.
- **Pitch-preserved SOLA/WSOLA time stretching** (`0.5×–2.0×`), **EBU R128 / LUFS loudness scanner**, **ReplayGain**, **Skip Silence**, **A–B Repeat**, **Sleep Timer** with 4-second fade-out, and **per-playlist / per-output-device EQ auto-switching**.
- **Live WASAPI output disconnect detection**, standalone **Audio Visualizer** (zero overhead when closed), and **decoded waveform seekbar**.

#### Material 3 Expressive Desktop UI
- Full dynamic **Google HCT** surface theming extracted from active album artwork (Tonal Spot, Vibrant, Expressive, Fruit Salad, Dark/AMOLED/Light modes).
- Embedded **`Google Sans Flex`** (`gflex_variable.ttf`) and **`Genre Variable`** (`genre_variable.ttf`) variable fonts with Tamil & Unicode fallback stacks.
- **Now Playing** with single centered cover, skip-only horizontal transition, warm HCT ambient glow, **Wavy / Waveform / Flat** seekbars, and Android's weighted **3-pill Play/Pause transport morph**.
- **Home (`Your Mix`)** with Cosmic Swirl artwork collage, Daily Mix card, Recently Played pills, Listening Stats summary, Audio Bookmarks, and customizable section layout.
- **Virtualized 7-tab Library** (`Songs`, `Albums`, `Artists`, `Genres`, `Playlists`, `Folders`, `Favorites`), Expressive Search (`Ctrl+K`), Drag-to-Reorder **Queue Drawer**, **Floating Desktop Mini-Widget**, **StandBy Mode (`F11`)**, and **11-category Settings hub**.

#### Synced Lyrics, Multi-Provider Covers & Library Tools
- Multi-source synced lyrics (**TTML word-by-word**, local `.lrc`, embedded tags, and 3-pass scored **LRCLIB** with smart title cleaning), live **`±0.5s` / `±0.1s` per-track sync offset**, seamless **full-window floating lyrics aura** with deep multi-stop edge dissolve and progressive distance blur, **Immersive Lyrics**, and **Lyrics Studio** LRC editor.
- **5-Provider Concurrent Auto-Cover Engine** (`iTunes IN`, `iTunes US`, `Deezer`, `Saavn`, `MusicBrainz / Cover Art Archive`) with consensus scoring, square/resolution verification, `art_overrides` persistence (never overwritten by rescans), live startup/watcher/on-play background fetching, and a Developer Options diagnostic log.
- Built-in **`lofty` Tag & Cover Editor** (single & bulk), **CUE sheet** & chapter support, **M3U / Exportify CSV** import & export, and **`.pxpl` v3/v4** backup import/export with smart Windows path matching.

#### Windows Native & Optional Services
- **Windows SMTC** hardware media keys & lock-screen overlay, **System Tray** with quick actions, **Close to Tray**, optional **Discord Rich Presence** IPC, and loopback automation IPC (`127.0.0.1:47391`).
- **Listening Stats & Recaps** with Canvas 2D shareable PNG card export (**Song**, **Lyric**, and **Receipt** cards).
- Opt-in integrations (all offline-first / off by default): **Navidrome / Subsonic**, **Jellyfin**, **ListenBrainz** (with offline scrobble queue), **Radio Browser**, and **11 AI providers**.

### Release Assets
- `PixelPlayer-1.0.0-x64-Portable.exe` — Single-file self-contained portable executable (no install required).
- `PixelPlayer-1.0.0-x64-Setup.exe` — Windows NSIS installer.
- `SHA256SUMS.txt` — SHA-256 checksums for verification.
