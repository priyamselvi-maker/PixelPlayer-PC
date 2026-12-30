<div align="center">

<img src="src-tauri/icons/icon.png" alt="PixelPlayer Logo" width="112" height="112" />

# PixelPlayer PC

### Native Windows Desktop Port of PixelPlayer — Material 3 Expressive

*An offline-first, audiophile-grade Windows music player built with **Rust**, **Tauri v2**, **Symphonia**, and **Google Material 3 Expressive** dynamic HCT theming.*

<p>
  <a href="https://github.com/priyamselvi-maker/PixelPlayer-PC/releases/tag/v1.1.0"><img src="https://img.shields.io/badge/Version-v1.1.0-6C4FF5?style=for-the-badge" alt="Version v1.1.0" /></a>
  <img src="https://img.shields.io/badge/Platform-Windows%2010%2F11%20x64-0078D4?style=for-the-badge&logo=windows11&logoColor=white" alt="Platform Windows 10/11 x64" />
  <img src="https://img.shields.io/badge/Built%20with-Rust%20%2B%20Tauri%20v2-DEA584?style=for-the-badge&logo=rust&logoColor=black" alt="Rust + Tauri v2" />
  <img src="https://img.shields.io/badge/License-GPL--3.0-2EA043?style=for-the-badge" alt="GPL-3.0 License" />
  <img src="https://img.shields.io/badge/Parity-144%2F144-ECB8CD?style=for-the-badge" alt="Feature Parity 144/144" />
</p>

<p>
  <a href="#download--install">Download</a> •
  <a href="#screenshots">Screenshots</a> •
  <a href="#highlights">Highlights</a> •
  <a href="#keyboard-shortcuts">Shortcuts</a> •
  <a href="#build-from-source">Build From Source</a> •
  <a href="#credits--disclaimer">Credits</a>
</p>

<br />

<img src="docs/screenshots/02-now-playing.png" alt="PixelPlayer PC Now Playing" width="900" />

</div>

---

## Screenshots

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/01-home-your-mix.png" alt="Home Your Mix" />
      <br /><sub><b>Home — Your Mix, Cosmic Swirl & Daily Mix</b></sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/03-lyrics-immersive.png" alt="Floating Synced Lyrics" />
      <br /><sub><b>Now Playing — Seamless Floating Synced Lyrics</b></sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/04-equalizer.png" alt="Equalizer and DSP" />
      <br /><sub><b>Equalizer — 10-Band, 16-Band Parametric & AutoEq</b></sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/05-library-search.png" alt="Library and Search" />
      <br /><sub><b>Library & Search — Expressive Genre Cards</b></sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/06-stats-recaps.png" alt="Stats and Recaps" />
      <br /><sub><b>Listening Stats, Recaps & Shareable PNG Cards</b></sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/07-settings.png" alt="Settings Hub" />
      <br /><sub><b>Settings — 11-Category Material 3 Expressive Hub</b></sub>
    </td>
  </tr>
</table>

---

## Highlights

### 🎧 Pure-Rust Audiophile Audio & DSP Engine
- **Format coverage:** Lossless & lossy decoding via **Symphonia** + pure-Rust **Opus** decoder (`FLAC`, `MP3`, `WAV`, `M4A/AAC`, `ALAC`, `OGG Vorbis`, `OPUS`, `AIFF`) outputting over **CPAL / WASAPI**.
- **Sample-accurate & race-free playback:** Monotonic `playback_epoch` + command coalescing drops stale intermediate loads when rapidly tapping `Next`/`Prev`, guarantees strict `0:00` track starts, and delivers `< 80 ms` instant Play/Pause micro-fades directly inside the real-time callback.
- **Zero-allocation `f64` DSP bank:** **10-band Graphic EQ**, **16-band Parametric EQ** (interactive SVG frequency-response graph), **8,850 bundled AutoEq headphone profiles**, **Crossfeed**, **Night Mode Compressor**, **Loudness Enhancer**, **Stereo Virtualizer**, **Stereo Balance**, and soft limiter.
- **Seamless transitions & smart audio:** Gapless playback, equal-power / linear / smooth-S crossfade (auto-clamped on short tracks), **pitch-preserved SOLA/WSOLA time stretching** (`0.5×–2.0×`), **EBU R128 / LUFS loudness scanner**, **ReplayGain**, **Skip Silence**, **A–B Repeat**, **Sleep Timer** with 4s fade-out, and per-playlist / per-output-device EQ auto-switching.

### 🎨 Material 3 Expressive Desktop UI
- **Dynamic HCT theming:** Extracts tonal surfaces live from album artwork using Google's HCT color engine (`Tonal Spot`, `Vibrant`, `Expressive`, `Fruit Salad`, plus `Dark`, `AMOLED`, and `Light` modes).
- **Embedded typography:** Bundles **`Google Sans Flex`** (`gflex_variable.ttf`) and **`Genre Variable`** (`genre_variable.ttf`) directly inside the executable with Tamil & Unicode fallback stacks.
- **Fluid motion:** Single centered album cover with skip-only horizontal transitions, animated **Wavy / Waveform / Flat** seekbars, weighted **3-pill Play/Pause transport morph**, lifted **Mini Player**, **Floating Desktop Mini-Widget**, and distraction-free **StandBy Mode (`F11`)**.
- **Virtualized library:** 7-tab Library (`Songs`, `Albums`, `Artists`, `Genres`, `Playlists`, `Folders`, `Favorites`) powered by `@tanstack/react-virtual`, drag-to-reorder **Queue Drawer**, `lofty` single/bulk **Tag & Cover Editor**, **CUE sheets**, **M3U / Exportify CSV**, and **Listening Stats / Shareable PNG Cards**.

### 📝 Synced Lyrics & 5-Provider Auto-Cover Engine
- **Synced lyrics:** Priority-configurable resolution across **TTML word-by-word**, local sidecar `.lrc`, embedded tags, and 3-pass scored **LRCLIB** with smart YouTube-noise title cleaning.
- **Live sync offset & floating aesthetic:** Per-track **`±0.5s` / `±0.1s` sync offset** saved in SQLite, **seamless full-window floating lyrics aura** with deep multi-stop edge dissolve and progressive distance blur, **Immersive Lyrics**, and **Lyrics Studio** LRC editor.
- **Zero-click multi-provider cover art:** Concurrently queries **iTunes IN**, **iTunes US**, **Deezer**, **JioSaavn**, and **MusicBrainz / Cover Art Archive**, consensus-scores title + duration + artist, verifies true square aspect (`>= 400×400`), stores protected overrides never overwritten by rescans, and runs automatically on startup, watched-folder drops, and on Play.

### 🪟 Windows Native & Optional Services
- **Windows integration:** **SMTC** hardware media keys & lock-screen overlay, **System Tray** controls, **Close to Tray**, live WASAPI output disconnect pause, optional **Discord Rich Presence**, **`.pxpl` v3/v4** Android backup import/export, canonical **`%APPDATA%\PixelPlayer`** persistent storage, **Windows DPAPI encrypted API key vault** (`vault.bin`), **automatic Desktop shortcut** on install, and a **built-in SHA-256 verified GitHub Auto-Updater**.
- **Opt-in self-hosted & online services:** Local-first by default, with optional toggles for **Navidrome / Subsonic**, **Jellyfin**, **ListenBrainz** (offline queue), **Radio Browser**, and **11 AI providers**.

---

## Download & Install

Grab the latest release from [**GitHub Releases (`v1.1.0`)**](https://github.com/priyamselvi-maker/PixelPlayer-PC/releases/tag/v1.1.0):

| Artifact | Best For | Notes |
| --- | --- | --- |
| **`PixelPlayer-1.1.0-x64-Setup.exe`** | Recommended Windows install | Single-file NSIS installer — **automatically creates a Desktop shortcut**, upgrades cleanly in place, and preserves `%APPDATA%\PixelPlayer`. |
| **`PixelPlayer-1.1.0-x64-Portable.exe`** | Zero-install portable use | **100% self-contained single executable** — shares `%APPDATA%\PixelPlayer` seamlessly with the installed app. |
| **`SHA256SUMS.txt`** | Checksum verification | Verified automatically by the built-in Auto-Updater (`Get-FileHash <file> -Algorithm SHA256`). |

> **Requirement:** Windows 10/11 (x64) with Microsoft Edge WebView2 Runtime (pre-installed on Windows 11).

---

## Keyboard Shortcuts

| Shortcut | Action |
| --- | --- |
| `Space` | Play / Pause |
| `Ctrl + K` | Open Search |
| `F11` | Toggle StandBy / Ambient Desk Mode |
| `Esc` | Close topmost modal, queue drawer, or Now Playing overlay |
| `Double-Click Cover (Left / Right)` | Seek `-10s` / `+10s` |
| Hardware Media Keys / Earbuds | Play, Pause, Next, Previous, Seek (via Windows SMTC) |

---

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Shell & Packaging** | Tauri v2, WebView2, NSIS |
| **Backend & Audio DSP** | Rust, `symphonia`, `opus-decoder`, `cpal`, `rtrb`, `rustfft`, custom `f64` Biquad / Crossfeed / Compressor / WSOLA |
| **Data & Metadata** | `rusqlite` (SQLite WAL), `lofty`, `walkdir`, `notify`, `image`, `material-colors` |
| **Windows Integration** | `souvlaki` (SMTC), System Tray, Discord named-pipe RPC, `reqwest` |
| **Frontend & Motion** | React 19, TypeScript, Vite, Tailwind CSS v4, Zustand, Framer Motion, `@tanstack/react-virtual` |

---

## Build From Source

```powershell
# Prerequisites: Git, Rust (x86_64-pc-windows-msvc), VS C++ Build Tools, Node.js 20+, WebView2
git clone https://github.com/priyamselvi-maker/PixelPlayer-PC.git
cd PixelPlayer-PC
npm install

# Development mode
npm run tauri dev

# Verify tests, Rust check & frontend build
cd src-tauri
cargo test --lib
cargo check
cd ..
npm run build

# Build self-contained release .exe + NSIS installer
npm run tauri build
```

---

## Credits & Disclaimer

- **PixelPlayer PC** is an independent community Windows desktop port inspired by the open-source Android app [**`PixelPlayerHQ/PixelPlayer`**](https://github.com/PixelPlayerHQ/PixelPlayer).
- Full credit to upstream creators **`@theovilardo`**, **`@lostf1sh`**, and all PixelPlayer contributors for the original Material 3 Expressive design system, icons, typography, and features.
- Licensed under the [**GNU General Public License v3.0 (`GPL-3.0`)**](LICENSE).
- *PixelPlayer PC is not affiliated with Google, Spotify, Apple, Deezer, JioSaavn, or MusicBrainz.*
