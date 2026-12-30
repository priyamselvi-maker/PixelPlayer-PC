import React, { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { invoke } from "@tauri-apps/api/core";
import { usePlayerStore } from "../store/usePlayerStore";
import { artworkUrl } from "../lib/utils";
import { AudioVisualizer } from "./AudioVisualizer";
import { Artwork } from "./Artwork";
import { Icon } from "./Icon";

/**
 * Dedicated standalone full-screen Visualizer screen (strictly separate from Now Playing).
 * Enables Rust FFT IPC ONLY while mounted — 0% CPU/IPC overhead otherwise.
 */
export const VisualizerScreen: React.FC = () => {
  const {
    visualizerScreenOpen,
    setVisualizerScreenOpen,
    tracks,
    playback,
    togglePlayback,
    skipNext,
    skipPrevious,
    visualizerStyle,
    setVisualizerStyle,
  } = usePlayerStore();

  const [showCover, setShowCover] = useState(true);
  const track = tracks.find((t) => t.id === playback.trackId) ?? null;
  const artSrc = artworkUrl(track?.artHash);

  useEffect(() => {
    if (!visualizerScreenOpen) return;
    void invoke("set_visualizer_enabled", { enabled: true }).catch(() => {});
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setVisualizerScreenOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      void invoke("set_visualizer_enabled", { enabled: false }).catch(() => {});
    };
  }, [visualizerScreenOpen, setVisualizerScreenOpen]);

  return (
    <AnimatePresence>
      {visualizerScreenOpen && (
        <motion.div
          key="standalone-visualizer"
          initial={{ opacity: 0, scale: 1.03 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.98 }}
          transition={{ type: "spring", stiffness: 320, damping: 32 }}
          className="fixed inset-0 z-[72] bg-[#08070C] text-white flex flex-col overflow-hidden"
        >
          {artSrc && (
            <img
              src={artSrc}
              alt=""
              className="absolute inset-0 w-full h-full object-cover opacity-30 scale-125 pointer-events-none"
              style={{ filter: "blur(80px) saturate(1.5)" }}
            />
          )}

          {/* Header */}
          <div className="relative z-10 flex items-center justify-between px-7 pt-6">
            <div className="flex items-center gap-2">
              <button
                onClick={() => setVisualizerStyle(visualizerStyle === "bars" ? "wave" : "bars")}
                className="h-9 px-4 rounded-full bg-white/12 hover:bg-white/22 text-[12px] font-medium capitalize cursor-pointer backdrop-blur-md"
              >
                Style: {visualizerStyle}
              </button>
              <button
                onClick={() => setShowCover((v) => !v)}
                className="h-9 px-4 rounded-full bg-white/12 hover:bg-white/22 text-[12px] font-medium cursor-pointer backdrop-blur-md"
              >
                {showCover ? "Hide Cover" : "Show Cover"}
              </button>
            </div>
            <button
              onClick={() => setVisualizerScreenOpen(false)}
              className="w-10 h-10 rounded-full flex items-center justify-center bg-white/12 hover:bg-white/22 cursor-pointer backdrop-blur-md"
              title="Close Visualizer (Esc)"
            >
              <Icon name="rounded_close" className="w-5 h-5" />
            </button>
          </div>

          {/* Center Artwork + Full-Width Live FFT */}
          <div className="relative z-10 flex-1 flex flex-col items-center justify-center px-10 gap-8">
            {showCover && track && (
              <div className="flex flex-col items-center gap-4 text-center">
                <Artwork artHash={track.artHash} artVersion={track.artVersion} className="w-44 h-44 rounded-[28px] shadow-2xl" />
                <div>
                  <div className="font-display-expressive text-[28px]">{track.title}</div>
                  <div className="text-[14px] text-white/70 mt-1">{track.artist}</div>
                </div>
              </div>
            )}
            <AudioVisualizer className="w-full max-w-4xl h-44" />
          </div>

          {/* Minimal Transport */}
          <div className="relative z-10 flex items-center justify-center gap-4 pb-8">
            <button onClick={() => void skipPrevious()} className="w-11 h-11 rounded-full flex items-center justify-center bg-white/12 hover:bg-white/22 cursor-pointer">
              <Icon name="rounded_skip_previous_filled" className="w-5 h-5" />
            </button>
            <button onClick={() => void togglePlayback()} className="w-14 h-14 rounded-full flex items-center justify-center bg-white text-black hover:scale-105 transition-transform cursor-pointer">
              <Icon name={playback.isPlaying ? "rounded_pause_filled" : "rounded_play_arrow_filled"} className="w-7 h-7" />
            </button>
            <button onClick={() => void skipNext()} className="w-11 h-11 rounded-full flex items-center justify-center bg-white/12 hover:bg-white/22 cursor-pointer">
              <Icon name="rounded_skip_next_filled" className="w-5 h-5" />
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
