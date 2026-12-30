import React, { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { invoke } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import type { LyricsResult, PlaybackSnapshot, ThemePair, Track } from "../lib/types";
import { applyThemeTokens } from "../lib/utils";
import { Artwork } from "./Artwork";
import { Icon } from "./Icon";

const widgetWin = getCurrentWindow();

/** Floating translucent M3 Expressive desktop mini-widget (`?view=widget`). */
export const DesktopWidget: React.FC = () => {
  const [tracks, setTracks] = useState<Track[]>([]);
  const [playback, setPlayback] = useState<PlaybackSnapshot | null>(null);
  const [pinned, setPinned] = useState(true);
  const [showLyrics, setShowLyrics] = useState(false);
  const [lyrics, setLyrics] = useState<LyricsResult | null>(null);

  useEffect(() => {
    // Transparent root for glass rounded card
    document.documentElement.style.background = "transparent";
    document.body.style.background = "transparent";

    void invoke<Track[]>("get_tracks").then(setTracks).catch(() => {});
    void invoke<PlaybackSnapshot>("get_playback_state").then(setPlayback).catch(() => {});

    const unlistenState = listen<PlaybackSnapshot>("playback-state", (e) => {
      const incoming = e.payload;
      setPlayback((cur) => {
        if (!cur) return incoming;
        if (incoming.playbackEpoch < cur.playbackEpoch) return cur;
        if (incoming.playbackEpoch === cur.playbackEpoch && incoming.seekEpoch < cur.seekEpoch) return cur;
        return incoming;
      });
    });
    const unlistenLib = listen("library-updated", () => {
      void invoke<Track[]>("get_tracks").then(setTracks).catch(() => {});
    });
    const unlistenTrack = listen<Track>("track-updated", (e) => {
      const u = e.payload;
      setTracks((prev) => prev.map((t) => (t.id === u.id ? u : t)));
    });
    const unlistenArt = listen<{ trackId: number; artHash: string | null; artVersion: number }>("track-artwork-updated", (e) => {
      const { trackId, artHash, artVersion } = e.payload;
      setTracks((prev) => prev.map((t) => (t.id === trackId ? { ...t, artHash, artVersion } : t)));
    });
    return () => {
      void unlistenState.then((u) => u());
      void unlistenLib.then((u) => u());
      void unlistenTrack.then((u) => u());
      void unlistenArt.then((u) => u());
    };
  }, []);

  const track = tracks.find((t) => t.id === playback?.trackId) ?? null;

  // Apply dynamic HCT album colors to the widget too!
  useEffect(() => {
    void invoke<ThemePair>("get_track_theme", {
      artHash: track?.artHash ?? null,
      paletteStyle: "tonal_spot",
      fallbackSeedHex: "#6C4FF5",
    })
      .then((pair) => applyThemeTokens(pair.dark, "dark"))
      .catch(() => {});
  }, [track?.artHash]);

  // Live lyric line for Mini-Widget drawer
  useEffect(() => {
    if (!showLyrics || !track?.id) return;
    void invoke<LyricsResult>("get_lyrics", { trackId: track.id, forceRefresh: false })
      .then(setLyrics)
      .catch(() => setLyrics(null));
  }, [showLyrics, track?.id]);

  const activeLyric = (() => {
    if (!lyrics?.isSynced || !lyrics.lines.length || !playback) return null;
    const pos = playback.positionMs - (lyrics.offsetMs || 0);
    let line = lyrics.lines[0]?.text ?? null;
    for (const l of lyrics.lines) {
      if (l.timeMs <= pos) line = l.text;
      else break;
    }
    return line;
  })();

  const togglePin = async () => {
    const next = !pinned;
    setPinned(next);
    await widgetWin.setAlwaysOnTop(next).catch(() => {});
  };

  const duration = playback?.durationMs || track?.durationMs || 0;
  const pct = duration > 0 && playback ? Math.min(100, (playback.positionMs / duration) * 100) : 0;

  return (
    <div
      data-tauri-drag-region
      className="h-screen w-screen p-2 flex items-center justify-center bg-transparent overflow-hidden"
    >
      <div
        data-tauri-drag-region
        className="relative w-full h-full rounded-[26px] px-3.5 py-2.5 flex items-center gap-3 bg-[var(--md-sys-color-surface-container-low)]/88 backdrop-blur-xl border border-[var(--md-sys-color-outline-variant)]/35 shadow-[0_14px_34px_rgba(0,0,0,0.48)] overflow-hidden m3-surface-transition"
      >
        {/* Micro progress bar */}
        <div className="absolute bottom-0 left-5 right-5 h-[2.5px] rounded-full bg-white/10 overflow-hidden pointer-events-none">
          <div
            className="h-full bg-[var(--md-sys-color-primary)] transition-[width] duration-100"
            style={{ width: `${pct}%` }}
          />
        </div>

        <Artwork
          artHash={track?.artHash}
          artVersion={track?.artVersion}
          className="w-16 h-16 rounded-[18px] shadow-md pointer-events-none"
          iconClassName="w-8 h-8"
        />

        <div data-tauri-drag-region className="min-w-0 flex-1">
          <div
            data-tauri-drag-region
            className="text-[14px] font-bold truncate text-[var(--md-sys-color-on-surface)] leading-tight"
          >
            {track ? track.title : "PixelPlayer"}
          </div>
          <div
            data-tauri-drag-region
            className="text-[11px] truncate text-[var(--md-sys-color-on-surface-variant)] mt-0.5"
          >
            {showLyrics && activeLyric ? (
              <span className="text-[var(--md-sys-color-primary)] font-medium">{activeLyric}</span>
            ) : track ? (
              track.artist
            ) : (
              "Ready to play"
            )}
          </div>

          <div className="flex items-center gap-1.5 mt-2">
            <button
              onClick={() => void emit("smtc-control", { action: "previous" })}
              className="w-7 h-7 rounded-full flex items-center justify-center text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)] hover:bg-white/10 cursor-pointer"
              title="Previous"
            >
              <Icon name="rounded_skip_previous_filled" className="w-4 h-4" />
            </button>
            <button
              onClick={() => void emit("smtc-control", { action: "toggle" })}
              className="w-8 h-8 rounded-full flex items-center justify-center bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] cursor-pointer hover:brightness-110"
              title="Play / Pause"
            >
              <Icon
                name={playback?.isPlaying ? "rounded_pause_filled" : "rounded_play_arrow_filled"}
                className="w-4 h-4"
              />
            </button>
            <button
              onClick={() => void emit("smtc-control", { action: "next" })}
              className="w-7 h-7 rounded-full flex items-center justify-center text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)] hover:bg-white/10 cursor-pointer"
              title="Next"
            >
              <Icon name="rounded_skip_next_filled" className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Right utility buttons */}
        <div className="flex flex-col items-center gap-1 shrink-0">
          <button
            onClick={() => void widgetWin.hide()}
            className="w-6 h-6 rounded-full flex items-center justify-center text-[var(--md-sys-color-on-surface-variant)] hover:bg-white/10 cursor-pointer"
            title="Hide widget"
          >
            <Icon name="rounded_close" className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setShowLyrics((v) => !v)}
            className={`w-6 h-6 rounded-full flex items-center justify-center cursor-pointer ${
              showLyrics
                ? "bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]"
                : "text-[var(--md-sys-color-on-surface-variant)] hover:bg-white/10"
            }`}
            title={showLyrics ? "Hide live lyric line" : "Show live lyric line"}
          >
            <Icon name="rounded_lyrics" className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => void togglePin()}
            className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] cursor-pointer ${
              pinned
                ? "bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]"
                : "text-[var(--md-sys-color-on-surface-variant)] hover:bg-white/10"
            }`}
            title={pinned ? "Always on Top: ON" : "Always on Top: OFF"}
          >
            📌
          </button>
          <button
            onClick={() => void invoke("show_main_window")}
            className="w-6 h-6 rounded-full flex items-center justify-center text-[var(--md-sys-color-on-surface-variant)] hover:bg-white/10 cursor-pointer"
            title="Open full PixelPlayer"
          >
            <Icon name="rounded_keyboard_arrow_down" className="w-4 h-4 rotate-180" />
          </button>
        </div>
      </div>
    </div>
  );
};
