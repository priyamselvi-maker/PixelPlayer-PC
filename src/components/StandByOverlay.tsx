import React, { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { usePlayerStore } from "../store/usePlayerStore";
import { artworkUrl } from "../lib/utils";
import { Artwork } from "./Artwork";
import { AudioVisualizer } from "./AudioVisualizer";
import { Icon } from "./Icon";

/** Full-screen distraction-free AMOLED StandBy / Ambient Desk Mode (F11 or button in Now Playing). */
export const StandByOverlay: React.FC = () => {
  const {
    standbyMode,
    setStandbyMode,
    tracks,
    playback,
    lyrics,
    togglePlayback,
    skipNext,
    skipPrevious,
  } = usePlayerStore();

  const [now, setNow] = useState(() => new Date());
  const [hovered, setHovered] = useState(false);

  useEffect(() => {
    if (!standbyMode) return;
    const win = getCurrentWindow();
    void win.setFullscreen(true).catch(() => {});
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => {
      clearInterval(timer);
      void win.setFullscreen(false).catch(() => {});
    };
  }, [standbyMode]);

  useEffect(() => {
    if (!standbyMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setStandbyMode(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [standbyMode, setStandbyMode]);

  const track = tracks.find((t) => t.id === playback.trackId) ?? null;
  const artSrc = artworkUrl(track?.artHash);

  const activeLyric = useMemo(() => {
    if (!lyrics?.isSynced || lyrics.lines.length === 0) return null;
    const pos = playback.positionMs - (lyrics.offsetMs || 0);
    let current = lyrics.lines[0];
    for (const l of lyrics.lines) {
      if (l.timeMs <= pos) current = l;
      else break;
    }
    return current;
  }, [lyrics, playback.positionMs]);

  const timeStr = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
  const dateStr = now.toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" });

  return (
    <AnimatePresence>
      {standbyMode && (
        <motion.div
          key="standby"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.35 }}
          onMouseMove={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
          className="fixed inset-0 z-[100] bg-black flex flex-col items-center justify-center overflow-hidden select-none"
        >
          {/* Ambient glow from album art */}
          {artSrc && (
            <img
              src={artSrc}
              alt=""
              style={{
                filter: "blur(96px) saturate(1.55)",
                opacity: 0.24,
                transform: "scale(1.3) translateZ(0)",
                willChange: "transform",
              }}
              className="absolute inset-0 w-full h-full object-cover pointer-events-none"
            />
          )}

          {/* Hover-only exit button */}
          <button
            onClick={() => setStandbyMode(false)}
            className={`absolute top-6 right-6 z-20 h-10 px-4 rounded-full bg-white/10 text-white/85 text-[12px] font-medium inline-flex items-center gap-1.5 backdrop-blur-md hover:bg-white/20 transition-opacity cursor-pointer ${
              hovered ? "opacity-100" : "opacity-0"
            }`}
          >
            Exit StandBy (Esc)
          </button>

          {/* Main Horizontal Desk Layout */}
          <div className="relative z-10 flex flex-col md:flex-row items-center justify-center gap-14 px-12 w-full max-w-6xl">
            {/* Giant Expressive Clock */}
            <div className="flex flex-col items-center md:items-start text-center md:text-left">
              <div
                className="text-[clamp(76px,13vw,156px)] leading-[0.88] tracking-tight text-white/95 tabular-nums"
                style={{
                  fontFamily: '"Google Sans Flex", system-ui, sans-serif',
                  fontVariationSettings: '"wght" 780, "wdth" 110, "ROND" 100',
                }}
              >
                {timeStr}
              </div>
              <div className="text-[18px] text-[var(--md-sys-color-primary)] font-medium mt-3 tracking-wide">
                {dateStr}
              </div>
              <div className="w-64 mt-6">
                <AudioVisualizer className="w-full h-12 opacity-80" />
              </div>
            </div>

            {/* Glowing Cover + Current Lyric */}
            {track && (
              <div className="flex flex-col items-center max-w-sm text-center">
                <motion.div
                  animate={{ scale: playback.isPlaying ? 1 : 0.94 }}
                  transition={{ type: "spring", stiffness: 280, damping: 24 }}
                  className="w-64 h-64 rounded-[36px] overflow-hidden shadow-[0_24px_80px_rgba(0,0,0,0.85)] ring-1 ring-white/10 mb-5"
                >
                  <Artwork artHash={track.artHash} artVersion={track.artVersion} className="w-full h-full rounded-[36px]" iconClassName="w-20 h-20" />
                </motion.div>
                <div className="text-[20px] font-bold text-white truncate max-w-full">{track.title}</div>
                <div className="text-[14px] text-white/60 truncate max-w-full mt-0.5">{track.artist}</div>
                {activeLyric && (
                  <p className="mt-4 text-[17px] leading-snug text-[var(--md-sys-color-primary)] font-semibold min-h-[2.8em]">
                    {activeLyric.isInstrumental ? "♪ ♪ ♪" : activeLyric.text}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Hover-only transport bar */}
          <div
            className={`absolute bottom-10 z-20 flex items-center gap-4 px-6 py-3 rounded-full bg-white/10 backdrop-blur-xl border border-white/10 transition-opacity duration-300 ${
              hovered ? "opacity-100" : "opacity-0"
            }`}
          >
            <button onClick={() => void skipPrevious()} className="text-white/85 hover:text-white cursor-pointer">
              <Icon name="rounded_skip_previous_filled" className="w-6 h-6" />
            </button>
            <button
              onClick={() => void togglePlayback()}
              className="w-12 h-12 rounded-full bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] flex items-center justify-center cursor-pointer"
            >
              <Icon
                name={playback.isPlaying ? "rounded_pause_filled" : "rounded_play_arrow_filled"}
                className="w-6 h-6"
              />
            </button>
            <button onClick={() => void skipNext()} className="text-white/85 hover:text-white cursor-pointer">
              <Icon name="rounded_skip_next_filled" className="w-6 h-6" />
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
