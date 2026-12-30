<div align="center">

<img src="src-tauri/icons/icon.png" alt="PixelPlayer PC — Pixel Player for Windows Logo" width="116" height="116" />

# PixelPlayer PC

### Pixel Player for Windows — Native Material 3 Expressive Music Player Built with Rust

**PixelPlayer PC** (also searched as **Pixel Player PC** or **PixelPlayer Desktop**) is a native Windows 10/11 desktop port of [PixelPlayer](https://github.com/PixelPlayerHQ/PixelPlayer) **built in Rust** with **Tauri v2**, pure-Rust **`symphonia` + `cpal`** audio, and **Material 3 Expressive** dynamic HCT theming — maintained by **[`priyamselvi-maker`](https://github.com/priyamselvi-maker)**.

<p>
  <img src="https://img.shields.io/badge/Built%20with-Rust-CE422B?style=for-the-badge&logo=rust&logoColor=white" alt="Built with Rust" />
  <img src="https://img.shields.io/badge/Framework-Tauri%20v2-24C8DB?style=for-the-badge&logo=tauri&logoColor=white" alt="Tauri v2" />
  <img src="https://img.shields.io/badge/Audio-Pure--Rust%20Symphonia%20%2B%20CPAL-DEA584?style=for-the-badge&logo=rust&logoColor=black" alt="Pure-Rust Audio Engine" />
  <a href="https://github.com/priyamselvi-maker/PixelPlayer-PC/releases/tag/v1.2.0"><img src="https://img.shields.io/badge/Version-v1.2.0-6C4FF5?style=for-the-badge" alt="Version v1.2.0" /></a>
  <img src="https://img.shields.io/badge/Platform-Windows%2010%2F11%20x64-0078D4?style=for-the-badge&logo=windows11&logoColor=white" alt="Platform Windows 10/11 x64" />
  <img src="https://img.shields.io/badge/License-GPL--3.0-2EA043?style=for-the-badge" alt="GPL-3.0 License" />
  <img src="https://img.shields.io/github/stars/priyamselvi-maker/PixelPlayer-PC?style=for-the-badge&color=ECB8CD" alt="GitHub Stars" />
</p>

<!-- Prominent Top Action Row -->
<p>
  <a href="https://github.com/priyamselvi-maker/PixelPlayer-PC/releases/download/v1.2.0/PixelPlayer-1.2.0-x64-Setup.exe"><img src="https://img.shields.io/badge/⬇%20Download%20Windows%20Installer-(v1.2.0)-6CE88B?style=for-the-badge&labelColor=1B2420" alt="Download Windows Installer v1.2.0" /></a>
  <a href="https://github.com/priyamselvi-maker/PixelPlayer-PC/releases/download/v1.2.0/PixelPlayer-1.2.0-x64-Portable.exe"><img src="https://img.shields.io/badge/📦%20Download%20Portable%20.exe-(v1.2.0)-82DBD7?style=for-the-badge&labelColor=182224" alt="Download Portable exe" /></a>
  <a href="https://priyamselvi-maker.github.io/PixelPlayer-PC/"><img src="https://img.shields.io/badge/🌐%20Live%20Website-GitHub%20Pages-C8BFFF?style=for-the-badge&labelColor=1E1B29" alt="Live Website" /></a>
  <a href="https://github.com/priyamselvi-maker/PixelPlayer-PC/stargazers"><img src="https://img.shields.io/badge/⭐%20Star%20on%20GitHub-Support%20the%20Port-FFD166?style=for-the-badge&labelColor=262118" alt="Star on GitHub" /></a>
  <a href="https://github.com/priyamselvi-maker/PixelPlayer-PC/issues/new?template=bug_report.md"><img src="https://img.shields.io/badge/🐞%20Report%20a%20Bug-Issues-FF8E8E?style=for-the-badge&labelColor=281B1B" alt="Report a Bug" /></a>
</p>

<br />

<img src="docs/screenshots/02-now-playing.png" alt="PixelPlayer PC Now Playing — Rust music player for Windows with Material 3 Expressive dynamic HCT palette and wavy seekbar" width="900" />

<!--
  VIDEO DEMO TIP: To embed an autoplay 15-second demo clip right here:
  1. Open README.md in the GitHub web editor (click the pencil icon).
  2. Drag & drop your 15s .mp4 screen recording directly onto this line.
  3. GitHub automatically generates an inline HTML5 video player URL!
-->

</div>

---

## Why Pure Rust?

Many desktop music players ship a heavy Electron/Chromium or JVM + `libmpv` runtime just to play local audio files. **PixelPlayer PC** is **made with Rust** from the audio decoder up to the DSP filter bank, wrapped in a featherweight **Tauri v2** shell:

| Feature | PixelPlayer PC (**Built in Rust + Tauri v2**) | Typical Electron / JVM Desktop Players |
| --- | --- | --- |
| **Installer Size** | **~7 MB** NSIS installer (single self-contained portable `.exe`) | 100–220 MB+ bundled runtime |
| **Audio & DSP Engine** | Pure-Rust **`symphonia` + `opus-decoder` + `cpal` + lock-free `f64` DSP** | Browser `<audio>`, JS Web Audio, or external `libmpv` |
| **Latency & Skipping** | Monotonic **`playback_epoch`** with **<80 ms instant pause** & zero-bleed rapid skipping | Buffered lag / stale audio overlap |
| **Equalizer & AutoEq** | **10-band Graphic, 16-band Parametric EQ & 8,850 built-in AutoEq profiles** | Basic 5–10 band EQ or plugins required |
| **Privacy & Security** | **100% offline-first**, Windows DPAPI-encrypted `vault.bin`, zero telemetry | Plaintext config or cloud account gates |
| **Dynamic Theming** | Live **Google HCT** album-art palette + embedded `Google Sans Flex` | Static dark theme |

---

## What's New in v1.2.0

- **Switchable Now Playing Layouts:** Toggle anytime between **`Immersive`** (seamless floating cover + full-window ambient lyrics aura) and **`Classic`** split card (warm tonal hero card, vertical M3E volume slider, lyrics below, and docked `Next Up` Queue panel on the right).
- **Fullscreen Backdrop Modes:** Cycle between **`Ambient`**, **`Split`**, and **`Plain`** directly from the Now Playing header or **Settings → Appearance**.
- **Full Desktop Keyboard Shortcuts + Cheatsheet (`Ctrl+/` or `F1`):** Complete playback, volume, seek, queue, navigation history (`Alt+←`/`Alt+→`), and mini-widget (`Ctrl+Shift+M`) hotkeys with an in-app M3E cheatsheet dialog.
- **Navigation History & Quick Access Sidebar:** Browser-style Back/Forward arrows in the TitleBar plus one-click `Quick Access` shortcuts (`Liked`, `Albums`, `Artists`, `Playlists`, `Folders`) in the expanded sidebar.
- **Right-Click Track Context Menu & Scroll Restoration:** Instant right-click actions (`Play`, `Play Next`, `Add to Queue`, `Favorite`, `Add to Playlist`, `Edit Tags & Cover`, `Fetch Official Cover`, `Track Transition`, **`Show in File Explorer`**) plus per-tab scroll-position memory.
- **Docked Bar Mini Player, Mini-Widget Lyrics & Home Polish:** Docked bar mode now adds Shuffle, Repeat, Mini-Widget toggle, and M3E Volume slider; the floating Mini-Widget gains a live synced lyric line toggle; **Home → `DAILY MIX`** gets a vibrant HCT gradient header band.
- **Rust Crash Reports & Live Contributors:** Global Rust panic hook saves JSON diagnostics to `%APPDATA%\PixelPlayer\crash_reports\` (view/copy/clear in **Settings → Developer Options**), plus live GitHub contributors inside **Settings → About**.
- **TTML Word-Sync & Marquee Polish:** Preserves exact whitespace between TTML syllable/word spans and keeps resting long track titles cleanly aligned at `0%`.

---

## Screenshots

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/01-home-your-mix.png" alt="PixelPlayer PC Home Your Mix with Cosmic Swirl and Daily Mix" />
      <br /><sub><b>Home — Your Mix, Cosmic Swirl &amp; Daily Mix</b></sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/03-lyrics-immersive.png" alt="Seamless Floating Synced Lyrics with progressive blur and music motifs" />
      <br /><sub><b>Now Playing — Seamless Floating Synced Lyrics</b></sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/04-equalizer.png" alt="10-Band Graphic, 16-Band Parametric EQ and AutoEq desktop equalizer" />
      <br /><sub><b>Equalizer — 10-Band, 16-Band Parametric &amp; AutoEq</b></sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/05-library-search.png" alt="Expressive Search and Genre cards" />
      <br /><sub><b>Library &amp; Search — Expressive Genre Cards</b></sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/06-stats-recaps.png" alt="Listening Stats, Recaps and Shareable PNG Cards" />
      <br /><sub><b>Listening Stats, Recaps &amp; Shareable PNG Cards</b></sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/07-settings.png" alt="11-Category Material 3 Expressive Settings Hub" />
      <br /><sub><b>Settings — 11-Category Material 3 Expressive Hub</b></sub>
    </td>
  </tr>
</table>

---

## Download & Install

Grab the latest release from [**GitHub Releases (`v1.2.0`)**](https://github.com/priyamselvi-maker/PixelPlayer-PC/releases/tag/v1.2.0):

| Artifact | Best For | Notes |
| --- | --- | --- |
| **`PixelPlayer-1.2.0-x64-Setup.exe`** | Recommended Windows install | Single-file NSIS installer — **automatically creates a Desktop shortcut**, upgrades cleanly in place, and preserves `%APPDATA%\PixelPlayer`. |
| **`PixelPlayer-1.2.0-x64-Portable.exe`** | Zero-install portable use | **100% self-contained single executable** — shares `%APPDATA%\PixelPlayer` seamlessly with the installed app. |
| **`SHA256SUMS.txt`** | Checksum verification | Verified automatically by the built-in Auto-Updater (`Get-FileHash <file> -Algorithm SHA256`). |

> **Windows SmartScreen Note:** Because this is an independent open-source `GPL-3.0` release without a paid EV code-signing certificate, Windows SmartScreen may show an *"Unknown publisher"* prompt on first launch — click **`More info → Run anyway`**. You can verify file integrity anytime against [`SHA256SUMS.txt`](https://github.com/priyamselvi-maker/PixelPlayer-PC/releases/tag/v1.2.0) or inspect and build the full open-source code below.

---

## Highlights

### 🎧 Pure-Rust Audiophile Audio & DSP Engine (`FLAC Player Windows`)
- **Format coverage:** Lossless & lossy decoding via **Symphonia** + pure-Rust **Opus** decoder (`FLAC`, `MP3`, `WAV`, `M4A/AAC`, `ALAC`, `OGG Vorbis`, `OPUS`, `AIFF`) outputting over **CPAL / WASAPI**.
- **Sample-accurate & race-free playback:** Monotonic `playback_epoch` + command coalescing drops stale intermediate loads when rapidly tapping `Next`/`Prev`, guarantees strict `0:00` track starts, and delivers `< 80 ms` instant Play/Pause micro-fades directly inside the real-time callback.
- **Zero-allocation `f64` DSP bank:** **10-band Graphic EQ**, **16-band Parametric EQ** (interactive SVG frequency-response graph), **8,850 bundled AutoEq headphone profiles**, **Crossfeed**, **Night Mode Compressor**, **Loudness Enhancer**, **Stereo Virtualizer**, **Stereo Balance**, and soft limiter.
- **Seamless transitions & smart audio:** Gapless playback, equal-power / linear / smooth-S crossfade, **pitch-preserved SOLA/WSOLA time stretching** (`0.5×–2.0×`), **EBU R128 / LUFS loudness scanner**, **ReplayGain**, **Skip Silence**, **A–B Repeat**, **Sleep Timer** with 4s fade-out, and per-playlist / per-output-device EQ auto-switching.

### 🎨 Material 3 Expressive Desktop UI
- **Dynamic HCT theming:** Extracts cohesive tonal surfaces live from album artwork using Google's HCT color engine (`Tonal Spot`, `Vibrant`, `Expressive`, `Fruit Salad`, plus `Dark`, `AMOLED`, and `Light` modes).
- **Embedded typography:** Bundles **`Google Sans Flex`** (`gflex_variable.ttf`) and **`Genre Variable`** (`genre_variable.ttf`) directly inside the executable with Tamil & Unicode fallback stacks.
- **Fluid motion:** **`Immersive`** & **`Classic`** Now Playing layouts, single centered cover with skip-only horizontal transitions, animated **Wavy / Waveform / Flat** seekbars, weighted **3-pill Play/Pause transport morph**, lifted **Floating Pill** or **Docked Bar** Mini Player, **Floating Desktop Mini-Widget**, and distraction-free **StandBy Mode (`F11`)**.
- **Virtualized library:** 7-tab Library (`Songs`, `Albums`, `Artists`, `Genres`, `Playlists`, `Folders`, `Favorites`), drag-to-reorder **Queue Drawer**, right-click context menus, `lofty` single/bulk **Tag & Cover Editor**, **CUE sheets**, **M3U / Exportify CSV**, and **Listening Stats / Shareable PNG Cards**.

### 📝 Synced Lyrics Player Windows & 5-Provider Auto-Cover Engine
- **Synced lyrics:** Priority-configurable resolution across **TTML word-by-word**, local sidecar `.lrc`, embedded tags, and 3-pass scored **LRCLIB** with smart YouTube-noise title cleaning.
- **Live sync offset & floating aesthetic:** Per-track **`±0.5s` / `±0.1s` sync offset** saved in SQLite, **seamless full-window floating lyrics aura** with deep multi-stop edge dissolve and progressive distance blur, **Immersive Lyrics**, and **Lyrics Studio** LRC editor.
- **Zero-click multi-provider cover art:** Concurrently queries **iTunes IN**, **iTunes US**, **Deezer**, **JioSaavn**, and **MusicBrainz / Cover Art Archive**, consensus-scores title + duration + artist, verifies true square aspect (`>= 400×400`), stores protected overrides never overwritten by rescans, and runs automatically on startup, watched-folder drops, and on Play.

### 🪟 Windows Native, Persistence & Security
- **Persistent canonical storage:** Installed and portable builds share **`%APPDATA%\PixelPlayer`** with crash-safe atomic `settings.json` mirroring, legacy migration, and Rust-authoritative hydration.
- **Encrypted local secret vault:** API keys and tokens (11 AI providers, ListenBrainz, Navidrome/Subsonic, Jellyfin) are encrypted with **Windows DPAPI** (`CryptProtectData`) inside `vault.bin` — never stored in plaintext JSON or `localStorage`.
- **Built-in SHA-256 verified Auto-Updater:** Checks GitHub Releases automatically on launch, shows release notes in an M3E dialog, verifies `SHA256SUMS.txt`, and upgrades cleanly in place while preserving all music folders, settings, and keys.
- **Windows integration:** **SMTC** hardware media keys & lock-screen overlay, **System Tray** controls, **Close to Tray**, live WASAPI output disconnect pause, optional **Discord Rich Presence**, **Crash Reports** viewer, **`.pxpl` v3/v4** Android backup import/export, and loopback automation IPC (`127.0.0.1:47391`).

---

## Keyboard Shortcuts

Press **`Ctrl + /`** or **`F1`** anytime inside PixelPlayer PC to open the full interactive shortcuts cheatsheet.

| Shortcut | Action |
| --- | --- |
| `Space` | Play / Pause |
| `Ctrl + →` / `Ctrl + ←` | Next / Previous Track |
| `→` / `←` | Seek Forward `+5s` / Backward `-5s` |
| `Ctrl + ↑` / `Ctrl + ↓` | Volume Up `+5%` / Down `-5%` |
| `M` | Mute / Unmute |
| `Ctrl + S` / `Ctrl + R` | Toggle Shuffle / Cycle Repeat |
| `L` | Toggle Favorite |
| `Ctrl + K` | Open Search |
| `Ctrl + Q` / `Alt + Q` | Toggle Queue Panel |
| `Alt + ←` / `Alt + →` | Navigate Back / Forward |
| `Ctrl + Shift + M` | Toggle Floating Mini-Widget |
| `F11` | Toggle StandBy Mode |
| `Ctrl + /` or `F1` | Open Shortcuts Cheatsheet |
| `Esc` | Close topmost modal, queue drawer, or Now Playing |

---

## FAQ

**What is PixelPlayer PC (Pixel Player PC)?**
PixelPlayer PC is an open-source, offline-first Windows 10/11 desktop port of Android PixelPlayer featuring Material 3 Expressive dynamic HCT theming, gapless lossless playback, a 16-band parametric equalizer, 8,850 AutoEq profiles, and synced lyrics.

**Is PixelPlayer PC built with Rust?**
Yes — the entire backend, audio decoding (`symphonia`, `opus-decoder`), WASAPI output (`cpal`), real-time `f64` DSP/EQ filter bank, SQLite persistence, DPAPI encrypted vault, cover-art engine, and crash reporting are **built in Rust** on top of **Tauri v2**.

**Who maintains PixelPlayer PC?**
PixelPlayer PC is maintained by **`priyamselvi-maker`** on GitHub (`https://github.com/priyamselvi-maker/PixelPlayer-PC`) as an independent GPL-3.0 community port of upstream [`PixelPlayerHQ/PixelPlayer`](https://github.com/PixelPlayerHQ/PixelPlayer).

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

- **PixelPlayer PC** is an independent community Windows desktop port maintained by [**`priyamselvi-maker`**](https://github.com/priyamselvi-maker), inspired by the open-source Android app [**`PixelPlayerHQ/PixelPlayer`**](https://github.com/PixelPlayerHQ/PixelPlayer).
- Full credit to upstream creators **`@theovilardo`**, **`@lostf1sh`**, and all PixelPlayer contributors for the original Material 3 Expressive design system, icons, typography, and features.
- Desktop layout & ergonomics inspiration credited respectfully to [**`adlifarizi/PixelPlayerDesktop`**](https://github.com/adlifarizi/PixelPlayerDesktop) (`GPL-3.0-or-later`, © 2026 Adli Farizi and contributors) for concepts such as Classic Split / Immersive layout switching, fullscreen backdrop modes, keyboard shortcuts cheatsheet, navigation history, and crash recovery.
- Licensed under the [**GNU General Public License v3.0 (`GPL-3.0`)**](LICENSE).
- *PixelPlayer PC is not affiliated with Google, Spotify, Apple, Deezer, JioSaavn, or MusicBrainz.*
