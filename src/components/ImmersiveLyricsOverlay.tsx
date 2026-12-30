import React, { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { invoke } from "@tauri-apps/api/core";
import { usePlayerStore } from "../store/usePlayerStore";
import { artworkUrl, formatTime } from "../lib/utils";
import { Icon } from "./Icon";
import { M3Slider } from "./M3Slider";
import { AmbientLyricsBackdrop } from "./AmbientLyricsBackdrop";
import { AmbientMusicMotifs, InstrumentalPulse } from "./AmbientMusicMotifs";
import { M3ESwitch } from "./m3e/M3ESwitch";

export const ImmersiveLyricsOverlay: React.FC = () => {
  const {
    immersiveLyricsOpen,
    setImmersiveLyricsOpen,
    tracks,
    playback,
    lyrics,
    seek,
    togglePlayback,
    skipNext,
    skipPrevious,
    prefs,
    updatePrefs,
  } = usePlayerStore();

  const [controlsVisible, setControlsVisible] = useState(true);
  const [showSettings, setShowSettings] = useState(false);
  const [hoverReading, setHoverReading] = useState(false);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const nudgeOffset = async (deltaMs: number) => {
    if (!track || !lyrics) return;
    const next = deltaMs === 0 ? 0 : (lyrics.offsetMs || 0) + deltaMs;
    try {
      const updated = await invoke<typeof lyrics>("update_lyrics_offset", {
        trackId: track.id,
        offsetMs: next,
      });
      usePlayerStore.setState({ lyrics: updated });
    } catch {
      // ignore
    }
  };
  const scrollRef = useRef<HTMLDivElement>(null);
  const lineRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const track = tracks.find((t) => t.id === playback.trackId) ?? null;
  const artSrc = artworkUrl(track?.artHash);
  const lp = prefs.lyricsPrefs;

  const activeIdx = useMemo(() => {
    if (!lyrics?.isSynced || lyrics.lines.length === 0) return -1;
    const pos = playback.positionMs - (lyrics.offsetMs || 0);
    let idx = -1;
    for (let i = 0; i < lyrics.lines.length; i++) {
      if (lyrics.lines[i].timeMs <= pos) idx = i;
      else break;
    }
    return idx;
  }, [lyrics, playback.positionMs]);

  useEffect(() => {
    if (!immersiveLyricsOpen || activeIdx < 0) return;
    const el = lineRefs.current[activeIdx];
    const container = scrollRef.current;
    if (el && container) {
      const targetTop = el.offsetTop - container.clientHeight / 2 + el.clientHeight / 2;
      container.scrollTo({ top: Math.max(0, targetTop), behavior: "smooth" });
    }
  }, [activeIdx, immersiveLyricsOpen]);

  useEffect(() => {
    if (!immersiveLyricsOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setImmersiveLyricsOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [immersiveLyricsOpen, setImmersiveLyricsOpen]);

  const wakeControls = () => {
    setControlsVisible(true);
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => {
      if (!showSettings) setControlsVisible(false);
    }, 3200);
  };

  const alignClass =
    lp.align === "center"
      ? "text-center items-center origin-center"
      : lp.align === "right"
        ? "text-right items-end origin-right"
        : "text-left items-start origin-left";

  const setLp = (patch: Partial<typeof lp>) =>
    updatePrefs({ lyricsPrefs: { ...lp, ...patch } });

  return (
    <AnimatePresence>
      {immersiveLyricsOpen && track && (
        <motion.div
          key="immersive-lyrics"
          initial={{ opacity: 0, scale: 1.03 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.98 }}
          transition={{ duration: 0.35, ease: [0.2, 0, 0, 1] }}
          onMouseMove={wakeControls}
          className="fixed inset-0 z-[70] flex flex-col overflow-hidden bg-[#09080E] text-white"
        >
          {/* Blurred album art backdrop */}
          {artSrc && (
            <div className="absolute inset-0 pointer-events-none overflow-hidden">
              <img
                src={artSrc}
                alt=""
                className="w-full h-full object-cover"
                style={{
                  filter: `blur(${prefs.lowRamMode ? 20 : 72}px) saturate(1.5)`,
                  opacity: 0.35,
                  transform: "scale(1.25)",
                }}
              />
              <div className="absolute inset-0 bg-gradient-to-b from-black/50 via-black/35 to-black/75" />
            </div>
          )}
          {lp.experimentalBlur && !prefs.lowRamMode && (
            <div
              className="absolute inset-0 pointer-events-none z-[1]"
              style={{
                background:
                  "radial-gradient(ellipse 68% 60% at 50% 50%, color-mix(in srgb, var(--md-sys-color-primary) 24%, transparent) 0%, color-mix(in srgb, var(--md-sys-color-tertiary) 12%, transparent) 44%, transparent 78%)",
              }}
            />
          )}
          <AmbientLyricsBackdrop
            active={lp.experimentalBlur && !prefs.lowRamMode}
            className="absolute inset-0 w-full h-full z-[1] pointer-events-none"
          />
          <AmbientMusicMotifs active={!prefs.lowRamMode} isPlaying={playback.isPlaying} />

          {/* Auto-hiding Header */}
          <div
            className={`relative z-20 flex items-center justify-between px-8 pt-6 pb-3 transition-opacity duration-300 ${
              controlsVisible || showSettings ? "opacity-100" : "opacity-0 pointer-events-none"
            }`}
          >
            <div className="min-w-0">
              <div className="font-display-expressive text-[22px] truncate">{track.title}</div>
              <div className="text-[13px] text-white/70 truncate">
                {track.artist} · {track.album}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => setShowSettings((v) => !v)}
                className="h-9 px-3.5 rounded-full bg-white/15 hover:bg-white/25 text-[12px] font-medium cursor-pointer backdrop-blur-md"
              >
                Lyrics Settings
              </button>
              <button
                onClick={() => setImmersiveLyricsOpen(false)}
                className="w-9 h-9 rounded-full flex items-center justify-center bg-white/15 hover:bg-white/25 cursor-pointer backdrop-blur-md"
                title="Exit Immersive Lyrics (Esc)"
              >
                <Icon name="rounded_close" className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Floating Lyrics Settings Drawer */}
          <AnimatePresence>
            {showSettings && (
              <motion.div
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                className="absolute top-20 right-8 z-30 w-72 rounded-[22px] p-4 bg-[#181622]/90 backdrop-blur-xl border border-white/15 flex flex-col gap-3 text-[12px]"
              >
                <div>
                  <div className="text-white/60 mb-1">Alignment</div>
                  <div className="grid grid-cols-4 gap-1">
                    {(["left", "center", "right", "auto"] as const).map((a) => (
                      <button
                        key={a}
                        onClick={() => setLp({ align: a })}
                        className={`h-7 rounded-full capitalize cursor-pointer ${
                          lp.align === a ? "bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] font-semibold" : "bg-white/10"
                        }`}
                      >
                        {a}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex flex-col gap-1">
                  <span className="flex justify-between text-white/70"><span>Font Size</span><span>{lp.fontSizePx}px</span></span>
                  <M3Slider min={16} max={40} value={lp.fontSizePx} onChange={(v) => setLp({ fontSizePx: v })} className="w-full" />
                </div>
                <div className="flex flex-col gap-1">
                  <span className="flex justify-between text-white/70"><span>Line Spacing</span><span>{lp.lineSpacing.toFixed(2)}</span></span>
                  <M3Slider min={1.1} max={2.0} step={0.05} value={lp.lineSpacing} onChange={(v) => setLp({ lineSpacing: v })} className="w-full" />
                </div>
                <div className="flex flex-col gap-1">
                  <span className="flex justify-between text-white/70"><span>Inactive Line Opacity</span><span>{Math.round(lp.inactiveDim * 100)}%</span></span>
                  <M3Slider min={0.12} max={0.75} step={0.03} value={lp.inactiveDim} onChange={(v) => setLp({ inactiveDim: v })} className="w-full" />
                </div>
                <div className="flex items-center justify-between">
                  <span>Experimental Blur &amp; Glow</span>
                  <M3ESwitch checked={lp.experimentalBlur} onChange={(v) => setLp({ experimentalBlur: v })} ariaLabel="Experimental Blur & Glow" />
                </div>
                <div className="flex items-center justify-between">
                  <span>Show Translations</span>
                  <M3ESwitch checked={lp.showTranslations} onChange={(v) => setLp({ showTranslations: v })} ariaLabel="Show Translations" />
                </div>
                <div className="flex items-center justify-between">
                  <span>Show Romanization</span>
                  <M3ESwitch checked={lp.showRomanization} onChange={(v) => setLp({ showRomanization: v })} ariaLabel="Show Romanization" />
                </div>
                {lyrics?.isSynced && (
                  <div className="pt-2 border-t border-white/10">
                    <div className="text-white/65 mb-1.5">Sync Offset</div>
                    <div className="flex items-center justify-between gap-1 text-[11px]">
                      <button onClick={() => void nudgeOffset(-500)} className="h-7 px-2 rounded-full bg-white/12 hover:bg-white/25 cursor-pointer">-0.5s</button>
                      <button onClick={() => void nudgeOffset(-100)} className="h-7 px-2 rounded-full bg-white/12 hover:bg-white/25 cursor-pointer">-0.1s</button>
                      <button onClick={() => void nudgeOffset(0)} className="h-7 px-2 rounded-full bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] font-mono font-bold cursor-pointer">
                        {((lyrics.offsetMs || 0) / 1000) >= 0 ? "+" : ""}{((lyrics.offsetMs || 0) / 1000).toFixed(1)}s
                      </button>
                      <button onClick={() => void nudgeOffset(100)} className="h-7 px-2 rounded-full bg-white/12 hover:bg-white/25 cursor-pointer">+0.1s</button>
                      <button onClick={() => void nudgeOffset(500)} className="h-7 px-2 rounded-full bg-white/12 hover:bg-white/25 cursor-pointer">+0.5s</button>
                    </div>
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>

          {/* Centered Scrollbar-Free Floating Lyrics Scroller with Progressive Blur-Fade */}
          <div
            ref={scrollRef}
            onMouseEnter={() => setHoverReading(true)}
            onMouseLeave={() => setHoverReading(false)}
            className="relative z-10 flex-1 overflow-y-auto overflow-x-hidden no-scrollbar lyrics-fade-mask lyrics-pane-transparent px-12 md:px-24 py-[28vh]"
          >
            {lyrics?.isSynced && lyrics.lines.length > 0 ? (
              <div className={`flex flex-col gap-6 max-w-4xl mx-auto ${alignClass}`}>
                {lyrics.lines.map((line, i) => {
                  const isActive = i === activeIdx;
                  const dist = activeIdx >= 0 ? Math.abs(i - activeIdx) : 0;
                  const isPast = activeIdx >= 0 && i < activeIdx;
                  // Deep Gaussian progressive blur-fade (0px -> 1.5px -> 4.5-6px, clears on hover!)
                  const blurPx =
                    !isActive && !hoverReading && !prefs.lowRamMode
                      ? dist === 1
                        ? 1.5
                        : Math.min(6.0, 4.5 + (dist - 2) * 0.75)
                      : 0;
                  const targetOpacity = hoverReading
                    ? isActive
                      ? 1
                      : 0.82
                    : isActive
                      ? 1
                      : dist === 1
                        ? 0.56
                        : Math.max(0.15, (isPast ? 0.28 : 0.34) - Math.max(0, dist - 2) * 0.06);
                  return (
                    <motion.button
                      key={`${i}-${line.timeMs}`}
                      ref={(el) => {
                        lineRefs.current[i] = el;
                      }}
                      dir={lp.align === "auto" ? "auto" : undefined}
                      onClick={() => void seek(Math.max(0, line.timeMs + (lyrics.offsetMs || 0)))}
                      animate={{
                        opacity: targetOpacity,
                        scale: isActive ? 1.06 : 1,
                      }}
                      transition={{ type: "spring", stiffness: 260, damping: 28 }}
                      className={`w-full cursor-pointer transition-[filter,color] duration-400 hover:!opacity-100 hover:!blur-none ${alignClass}`}
                      style={{
                        fontSize: `${Math.round(lp.fontSizePx * 1.48)}px`,
                        lineHeight: lp.lineSpacing,
                        fontWeight: isActive ? 800 : 500,
                        filter: blurPx > 0 ? `blur(${blurPx.toFixed(1)}px)` : "none",
                        textShadow:
                          lp.experimentalBlur && isActive
                            ? "0 0 32px color-mix(in srgb, var(--md-sys-color-primary) 58%, transparent)"
                            : undefined,
                        fontFamily: '"Google Sans Flex", "Noto Sans Tamil", "Nirmala UI", system-ui, sans-serif',
                        fontVariationSettings: isActive
                          ? '"wght" 820, "ROND" 100'
                          : '"wght" 500, "ROND" 100',
                      }}
                    >
                      {line.words && line.words.length > 0 ? (
                        <span>
                          {line.words.map((w, wi) => {
                            const lit = playback.positionMs >= w.startMs;
                            const needsSpace =
                              wi < line.words!.length - 1 &&
                              !/\s$/.test(w.text) &&
                              !/^\s/.test(line.words![wi + 1].text);
                            return (
                              <span
                                key={wi}
                                className="transition-opacity duration-150"
                                style={{
                                  opacity: isActive ? (lit ? 1 : 0.45) : 1,
                                  color: isActive && lit ? "var(--md-sys-color-primary)" : undefined,
                                }}
                              >
                                {w.text}
                                {needsSpace ? " " : ""}
                              </span>
                            );
                          })}
                        </span>
                      ) : line.isInstrumental ? (
                        <InstrumentalPulse isPlaying={playback.isPlaying && isActive} />
                      ) : (
                        line.text
                      )}

                      {lp.showRomanization && line.romanization && (
                        <div className="text-[0.52em] font-normal opacity-75 mt-1">
                          {line.romanization}
                        </div>
                      )}
                      {lp.showTranslations && line.translation && (
                        <div className="text-[0.5em] font-normal opacity-65 mt-0.5 italic">
                          {line.translation}
                        </div>
                      )}
                    </motion.button>
                  );
                })}
              </div>
            ) : (
              <div className="h-full flex items-center justify-center text-white/60 text-[18px]">
                No synced lyrics available for this track.
              </div>
            )}
          </div>

          {/* Auto-hiding bottom transport pill */}
          <div
            className={`relative z-20 flex items-center justify-center gap-4 pb-7 pt-2 transition-opacity duration-300 ${
              controlsVisible || showSettings ? "opacity-100" : "opacity-0 pointer-events-none"
            }`}
          >
            <span className="text-[12px] tabular-nums text-white/70 w-12 text-right">
              {formatTime(playback.positionMs)}
            </span>
            <button
              onClick={() => void skipPrevious()}
              className="w-10 h-10 rounded-full flex items-center justify-center bg-white/15 hover:bg-white/25 cursor-pointer"
            >
              <Icon name="rounded_skip_previous_filled" className="w-5 h-5" />
            </button>
            <motion.button
              whileTap={{ scale: 0.9 }}
              animate={{ borderRadius: playback.isPlaying ? "15px" : "9999px" }}
              transition={{ type: "spring", stiffness: 420, damping: 26 }}
              onClick={() => void togglePlayback()}
              className="w-12 h-12 flex items-center justify-center bg-white text-black hover:scale-105 cursor-pointer shadow-lg"
            >
              <Icon
                name={playback.isPlaying ? "rounded_pause_filled" : "rounded_play_arrow_filled"}
                className="w-6 h-6"
              />
            </motion.button>
            <button
              onClick={() => void skipNext()}
              className="w-10 h-10 rounded-full flex items-center justify-center bg-white/15 hover:bg-white/25 cursor-pointer"
            >
              <Icon name="rounded_skip_next_filled" className="w-5 h-5" />
            </button>
            <span className="text-[12px] tabular-nums text-white/70 w-12">
              {formatTime(playback.durationMs)}
            </span>
          </div>

          {/* Floating circular ^ pill when bottom bar auto-hides */}
          {!controlsVisible && !showSettings && (
            <button
              onClick={wakeControls}
              className="fixed bottom-5 left-1/2 -translate-x-1/2 z-30 w-10 h-10 rounded-full bg-white/18 hover:bg-white/28 backdrop-blur-md flex items-center justify-center text-white shadow-lg cursor-pointer transition-all"
              title="Show controls"
            >
              <Icon name="rounded_keyboard_arrow_down" className="w-5 h-5 rotate-180" />
            </button>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
};
