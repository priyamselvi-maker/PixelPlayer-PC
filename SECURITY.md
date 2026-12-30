# Security Policy

## Supported Versions

| Version | Supported |
| --- | --- |
| `1.0.x` | Yes |

## Privacy & Local-First Design

- Your music library, SQLite database, playlists, lyrics cache, listening history, and cover cache remain **100% local** in your Windows `%APPDATA%` directory.
- Optional online services (LRCLIB, Cover Art providers, Radio Browser, ListenBrainz, Navidrome/Subsonic, Jellyfin, Discord RPC, and AI providers) are clearly controllable in **Settings**.
- API keys entered for optional AI or server integrations are stored locally and never sent anywhere other than the provider endpoint you explicitly configure.
- The local automation IPC listener binds strictly to loopback (`127.0.0.1:47391`) and is not exposed to external networks.

## Reporting a Vulnerability

If you discover a security vulnerability in PixelPlayer PC, please open a **private security advisory** via GitHub Security Advisories on this repository rather than posting exploit details in a public issue. Include:

- Steps to reproduce or proof-of-concept
- Affected version (`1.0.0`, etc.) and Windows version
- Expected vs. actual behavior

We aim to acknowledge reports within 72 hours and coordinate a fix before public disclosure.
