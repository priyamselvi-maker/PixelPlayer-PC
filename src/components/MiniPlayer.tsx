import React from "react";
import { motion } from "framer-motion";
import { invoke } from "@tauri-apps/api/core";
import { usePlayerStore } from "../store/usePlayerStore";
import { Artwork } from "./Artwork";
import { Icon } from "./Icon";
import { M3Slider } from "./M3Slider";

/**
 * Lifted, ultra-clean Android Material 3 Expressive Floating Mini Player ("Now Bar"):
 * - Floats cleanly 24px above the bottom edge (never collides with Windows dock/taskbar)
 * - Rich warm dynamic HCT tint derived from the currently playing song's cover art
 * - Zero noisy bitrate strings, zero raw volume slider clutter, zero redundant chevrons
 */
export const MiniPlayer: React.FC = () => {
  const {
    tracks,
    playback,
    togglePlayback,
    skipNext,
    skipPrevious,
    toggleShuffle,
    cycleRepeat,
    setVolume,
    toggleMute,
    toggleFavorite,
    setPlayerExpanded,
    queueOpen,
    setQueueOpen,
    miniPlayerStyle,
    prefs,
  } = usePlayerStore();
  const progStyle = prefs.miniPlayerProgressStyle;

  const track = tracks.find((t) => t.id === playback.trackId) ?? null;
  const duration = playback.durationMs || track?.durationMs || 0;
  const progress = duration > 0 ? Math.min(100, (playback.positionMs / duration) * 100) : 0;

  if (!track) return null;

  const isFloating = miniPlayerStyle === "floating";

  return (
    <motion.div
      initial={{ y: 96, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ type: "spring", stiffness: 360, damping: 32 }}
      style={{
        backgroundColor: isFloating
          ? "color-mix(in srgb, var(--md-sys-color-primary-container) 42%, var(--md-sys-color-surface-container-high))"
          : "var(--md-sys-color-surface-container-low)",
      }}
      className={`shrink-0 z-30 flex items-center justify-between gap-3 overflow-hidden m3-surface-transition ${
        isFloating
          ? "fixed bottom-6 left-1/2 -translate-x-1/2 w-[min(640px,calc(100vw-240px))] min-w-[340px] h-[68px] pl-2.5 pr-3 rounded-[30px] backdrop-blur-2xl border border-[var(--md-sys-color-primary)]/18 shadow-[0_18px_42px_rgba(0,0,0,0.42)]"
          : "relative h-16 px-4 w-full border-t border-[var(--md-sys-color-outline-variant)]/20"
      }`}
    >
      {/* Subtle integrated progress accent along bottom edge or pill fill */}
      {progStyle === "line" && (
        <div className="absolute bottom-0 left-7 right-7 h-[2.5px] rounded-full bg-[var(--md-sys-color-on-surface)]/10 overflow-hidden pointer-events-none">
          <div
            className="h-full bg-[var(--md-sys-color-primary)] transition-[width] duration-100 ease-linear"
            style={{ width: `${progress}%` }}
          />
        </div>
      )}
      {progStyle === "fill" && (
        <div
          className="absolute inset-y-0 left-0 bg-[var(--md-sys-color-primary)]/16 transition-[width] duration-100 ease-linear pointer-events-none"
          style={{ width: `${progress}%` }}
        />
      )}

      {/* Left: Rounded cover + Bold Title & Muted Artist (click expands Now Playing) */}
      <button
        onClick={() => setPlayerExpanded(true)}
        className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer group rounded-full py-1 pr-2 relative z-10"
        title="Open Now Playing"
      >
        <div className="relative shrink-0">
          {progStyle === "ring" && (
            <svg className="absolute -inset-1 w-[56px] h-[56px] -rotate-90 pointer-events-none" viewBox="0 0 40 40">
              <circle cx="20" cy="20" r="18" fill="none" stroke="var(--md-sys-color-on-surface)" strokeOpacity="0.14" strokeWidth="2.2" />
              <circle
                cx="20"
                cy="20"
                r="18"
                fill="none"
                stroke="var(--md-sys-color-primary)"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeDasharray={`${(progress / 100) * 113.1} 113.1`}
              />
            </svg>
          )}
          <Artwork
            artHash={track.artHash}
            artVersion={track.artVersion}
            className={`w-12 h-12 shadow-sm group-hover:scale-[1.04] transition-transform ${progStyle === "ring" ? "rounded-full" : "rounded-[14px]"}`}
          />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[14px] font-bold truncate text-[var(--md-sys-color-on-surface)] leading-tight">
            {track.title}
          </div>
          <div className="text-[12px] truncate text-[var(--md-sys-color-on-surface-variant)] leading-tight mt-0.5">
            {track.artist}
          </div>
        </div>
      </button>

      {/* Right: Clean, airy transport + Heart + Queue (plus desktop volume/shuffle/repeat on Docked bar) */}
      <div className="flex items-center gap-1 shrink-0 relative z-10">
        {!isFloating && (
          <button
            onClick={() => void toggleShuffle()}
            className={`hidden md:flex w-8 h-8 rounded-full items-center justify-center transition-all cursor-pointer ${
              playback.shuffle
                ? "text-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-primary)]/14"
                : "text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-on-surface)]/10"
            }`}
            title="Shuffle (Ctrl+S)"
          >
            <Icon name="rounded_shuffle" className="w-4 h-4" />
          </button>
        )}

        <button
          onClick={() => void skipPrevious()}
          className="w-9 h-9 rounded-full flex items-center justify-center text-[var(--md-sys-color-on-surface)]/80 hover:bg-[var(--md-sys-color-on-surface)]/10 active:scale-90 transition-all cursor-pointer"
          aria-label="Previous"
        >
          <Icon name="rounded_skip_previous_filled" className="w-5 h-5" />
        </button>

        <motion.button
          whileTap={{ scale: 0.9 }}
          onClick={() => void togglePlayback()}
          animate={{ borderRadius: playback.isPlaying ? "15px" : "999px" }}
          transition={{ type: "spring", stiffness: 460, damping: 28 }}
          className="w-11 h-11 flex items-center justify-center bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] shadow-md hover:brightness-110 cursor-pointer m3-surface-transition"
          aria-label={playback.isPlaying ? "Pause" : "Play"}
        >
          <Icon
            name={playback.isPlaying ? "rounded_pause_filled" : "rounded_play_arrow_filled"}
            className="w-6 h-6"
          />
        </motion.button>

        <button
          onClick={() => void skipNext()}
          className="w-9 h-9 rounded-full flex items-center justify-center text-[var(--md-sys-color-on-surface)]/80 hover:bg-[var(--md-sys-color-on-surface)]/10 active:scale-90 transition-all cursor-pointer"
          aria-label="Next"
        >
          <Icon name="rounded_skip_next_filled" className="w-5 h-5" />
        </button>

        {!isFloating && (
          <button
            onClick={() => void cycleRepeat()}
            className={`hidden md:flex w-8 h-8 rounded-full items-center justify-center transition-all cursor-pointer ${
              playback.repeatMode !== "off"
                ? "text-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-primary)]/14"
                : "text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-on-surface)]/10"
            }`}
            title={`Repeat: ${playback.repeatMode} (Ctrl+R)`}
          >
            <Icon name={playback.repeatMode === "one" ? "rounded_repeat_one" : "rounded_repeat"} className="w-4 h-4" />
          </button>
        )}

        <button
          onClick={() => void toggleFavorite(track.id)}
          className={`w-9 h-9 rounded-full flex items-center justify-center transition-all active:scale-90 cursor-pointer ml-0.5 ${
            track.isFavorite
              ? "text-[var(--md-sys-color-primary)]"
              : "text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-on-surface)]/10"
          }`}
          aria-label="Favorite"
        >
          <Icon name={track.isFavorite ? "round_favorite" : "round_favorite_border"} className="w-[18px] h-[18px]" />
        </button>

        {!isFloating && (
          <div className="hidden lg:flex items-center gap-1.5 mx-1.5 px-2 h-8 rounded-full bg-[var(--md-sys-color-surface-container-highest)]/50">
            <button onClick={() => void toggleMute()} className="cursor-pointer opacity-75 hover:opacity-100" title="Mute (M)">
              <Icon name="rounded_volume_down" className="w-4 h-4" />
            </button>
            <M3Slider
              min={0}
              max={1}
              step={0.01}
              value={playback.isMuted ? 0 : playback.volume}
              onChange={(v) => void setVolume(v)}
              className="w-20"
            />
          </div>
        )}

        {!isFloating && (
          <button
            onClick={() => void invoke("toggle_widget")}
            className="hidden md:flex w-8 h-8 rounded-full items-center justify-center text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-on-surface)]/10 cursor-pointer"
            title="Toggle Mini-Widget (Ctrl+Shift+M)"
          >
            <Icon name="rounded_monitoring" className="w-4 h-4" />
          </button>
        )}

        <button
          onClick={() => setQueueOpen(!queueOpen)}
          className={`w-9 h-9 rounded-full flex items-center justify-center transition-all active:scale-90 cursor-pointer ${
            queueOpen
              ? "bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]"
              : "text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-on-surface)]/10"
          }`}
          aria-label="Queue"
          title="Next up (Ctrl+Q)"
        >
          <Icon name="rounded_queue_music" className="w-[18px] h-[18px]" />
        </button>
      </div>
    </motion.div>
  );
};
