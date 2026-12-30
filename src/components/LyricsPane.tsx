import React, { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { invoke } from "@tauri-apps/api/core";
import { usePlayerStore } from "../store/usePlayerStore";
import type { LyricsSearchCandidate } from "../lib/types";
import { formatTime } from "../lib/utils";
import { Icon } from "./Icon";
import { M3Slider } from "./M3Slider";
import { M3ESwitch } from "./m3e/M3ESwitch";
import { InstrumentalPulse } from "./AmbientMusicMotifs";
import { LyricsStudio } from "./LyricsStudio";

const SOURCE_LABELS: Record<string, string> = {
  local_ttml: "TTML",
  local_lrc: "Local",
  embedded: "Embedded",
  lrclib: "LRCLIB",
  user: "Edited",
  instrumental: "Instrumental",
  none: "No lyrics",
};

interface LyricsPaneProps {
  compact?: boolean;
}

export const LyricsPane: React.FC<LyricsPaneProps> = ({ compact = false }) => {
  const {
    tracks,
    playback,
    lyrics,
    lyricsLoading,
    loadLyrics,
    applyLyricsMatch,
    seek,
    prefs,
    updatePrefs,
    setImmersiveLyricsOpen,
  } = usePlayerStore();

  const lp = prefs.lyricsPrefs;
  const [mode, setMode] = useState<"view" | "search" | "studio" | "prefs">("view");
  const [menuOpen, setMenuOpen] = useState(false);
  const [showOffsetBar, setShowOffsetBar] = useState(false);
  const [searchMode, setSearchMode] = useState<"title" | "both">("title");
  const [coreTitle, setCoreTitle] = useState("");
  const [hoverReading, setHoverReading] = useState(false);
  const [searchText, setSearchText] = useState("");
  const [searching, setSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<LyricsSearchCandidate[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const lineRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const track = tracks.find((t) => t.id === playback.trackId) ?? null;

  useEffect(() => {
    setMode("view");
    setMenuOpen(false);
    setCandidates([]);
    setHasSearched(false);
    setSearchError(null);
    if (track) {
      void invoke<string>("get_core_title", { trackId: track.id })
        .then((core) => {
          const clean = core || track.title;
          setCoreTitle(clean);
          setSearchText(searchMode === "title" ? clean : `${clean} ${track.artist}`.trim());
        })
        .catch(() => {
          setCoreTitle(track.title);
          setSearchText(track.title);
        });
    }
  }, [track?.id]);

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
      // ignore if no lyrics loaded yet
    }
  };

  const resetLyricsForTrack = async () => {
    if (!track) return;
    await invoke("reset_track_lyrics", { trackId: track.id });
    void loadLyrics(track.id, true);
  };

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
    if (mode !== "view" || activeIdx < 0) return;
    const el = lineRefs.current[activeIdx];
    const container = scrollRef.current;
    if (el && container) {
      const targetTop = el.offsetTop - container.clientHeight / 2 + el.clientHeight / 2;
      container.scrollTo({ top: Math.max(0, targetTop), behavior: "smooth" });
    }
  }, [activeIdx, mode]);

  const handleManualSearch = async () => {
    const q = searchText.trim();
    if (!q) return;
    setSearching(true);
    setSearchError(null);
    setHasSearched(false);
    setCandidates([]);
    try {
      const res = await invoke<LyricsSearchCandidate[]>("search_lyrics_online", { query: q });
      setCandidates(res);
      setHasSearched(true);
    } catch (err) {
      setSearchError(typeof err === "string" ? err : String(err));
      setHasSearched(true);
    } finally {
      setSearching(false);
    }
  };

  if (!track) {
    return (
      <div className="h-full flex flex-col items-center justify-center text-[var(--md-sys-color-on-surface-variant)]/70 p-6 text-center">
        <Icon name="rounded_lyrics" className="w-10 h-10 mb-2 opacity-60" />
        <p className="text-[13px]">Play a track to see synced lyrics.</p>
      </div>
    );
  }

  if (mode === "studio") {
    return <LyricsStudio track={track} onClose={() => setMode("view")} />;
  }

  return (
    <div className="relative h-full flex flex-col min-h-0 lyrics-pane-transparent" onClick={() => menuOpen && setMenuOpen(false)}>
      {/* Minimal single floating overflow pill (mirrors Android LyricsSheet serenity) */}
      <div className="absolute top-1 right-1 z-20 flex items-center gap-1.5">
        {mode !== "view" && (
          <button
            onClick={() => setMode("view")}
            className="h-7 px-3 rounded-full text-[11px] font-medium bg-[var(--md-sys-color-surface-container-highest)]/85 backdrop-blur-md text-[var(--md-sys-color-on-surface)] cursor-pointer"
          >
            Back
          </button>
        )}
        <button
          onClick={(e) => {
            e.stopPropagation();
            setMenuOpen((v) => !v);
          }}
          className="h-7 px-2.5 rounded-full inline-flex items-center gap-1.5 text-[11px] font-medium bg-[var(--md-sys-color-on-surface)]/8 hover:bg-[var(--md-sys-color-on-surface)]/16 text-[var(--md-sys-color-on-surface-variant)] opacity-60 hover:opacity-100 transition-all backdrop-blur-md cursor-pointer"
          title="Lyrics options"
        >
          <span>{SOURCE_LABELS[lyrics?.source ?? "none"] ?? "Lyrics"}</span>
          <Icon name="rounded_more_horiz" className="w-4 h-4" />
        </button>

        <AnimatePresence>
          {menuOpen && (
            <motion.div
              initial={{ opacity: 0, y: -6, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -6, scale: 0.96 }}
              transition={{ duration: 0.14 }}
              onClick={(e) => e.stopPropagation()}
              className="absolute right-0 top-9 w-48 rounded-[18px] p-1.5 bg-[var(--md-sys-color-surface-container-high)]/95 backdrop-blur-xl border border-[var(--md-sys-color-outline-variant)]/25 shadow-2xl text-[12.5px] flex flex-col gap-0.5"
            >
              {!compact && (
                <button onClick={() => { setMenuOpen(false); setImmersiveLyricsOpen(true); }} className="h-8 px-3 rounded-xl text-left hover:bg-[var(--md-sys-color-on-surface)]/8 cursor-pointer">
                  Immersive Mode
                </button>
              )}
              <button onClick={() => { setMenuOpen(false); setShowOffsetBar((v) => !v); }} className="h-8 px-3 rounded-xl text-left flex items-center justify-between hover:bg-[var(--md-sys-color-on-surface)]/8 cursor-pointer">
                <span>Sync Offset</span>
                <span className="text-[10.5px] font-mono text-[var(--md-sys-color-primary)]">
                  {((lyrics?.offsetMs ?? 0) / 1000) >= 0 ? "+" : ""}{((lyrics?.offsetMs ?? 0) / 1000).toFixed(1)}s
                </span>
              </button>
              <button onClick={() => { setMenuOpen(false); setMode("search"); }} className="h-8 px-3 rounded-xl text-left hover:bg-[var(--md-sys-color-on-surface)]/8 cursor-pointer">
                Search LRCLIB
              </button>
              <button onClick={() => { setMenuOpen(false); setMode("studio"); }} className="h-8 px-3 rounded-xl text-left hover:bg-[var(--md-sys-color-on-surface)]/8 cursor-pointer">
                Lyrics Studio
              </button>
              <button onClick={() => { setMenuOpen(false); setMode("prefs"); }} className="h-8 px-3 rounded-xl text-left hover:bg-[var(--md-sys-color-on-surface)]/8 cursor-pointer">
                Lyrics Settings
              </button>
              <button onClick={() => { setMenuOpen(false); void resetLyricsForTrack(); }} className="h-8 px-3 rounded-xl text-left hover:bg-[var(--md-sys-color-on-surface)]/8 cursor-pointer">
                Reset &amp; Re-fetch
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Inline Lyrics Settings Mode */}
      {showOffsetBar && mode === "view" && lyrics?.isSynced && (
        <div className="absolute top-10 left-1/2 -translate-x-1/2 z-30 flex items-center gap-1 px-2 py-1 rounded-full bg-[var(--md-sys-color-surface-container-high)]/92 backdrop-blur-xl border border-[var(--md-sys-color-outline-variant)]/20 shadow-lg text-[11px]">
          <button onClick={() => void nudgeOffset(-500)} className="h-7 px-2.5 rounded-full hover:bg-[var(--md-sys-color-primary-container)] font-semibold cursor-pointer">-0.5s</button>
          <button onClick={() => void nudgeOffset(-100)} className="h-7 px-2 rounded-full hover:bg-[var(--md-sys-color-primary-container)] cursor-pointer">-0.1s</button>
          <button
            onClick={() => void nudgeOffset(0)}
            title="Click to reset offset to 0.0s"
            className="h-7 px-2.5 rounded-full bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] font-mono font-bold cursor-pointer"
          >
            {((lyrics.offsetMs || 0) / 1000) >= 0 ? "+" : ""}{((lyrics.offsetMs || 0) / 1000).toFixed(1)}s
          </button>
          <button onClick={() => void nudgeOffset(100)} className="h-7 px-2 rounded-full hover:bg-[var(--md-sys-color-primary-container)] cursor-pointer">+0.1s</button>
          <button onClick={() => void nudgeOffset(500)} className="h-7 px-2.5 rounded-full hover:bg-[var(--md-sys-color-primary-container)] font-semibold cursor-pointer">+0.5s</button>
        </div>
      )}

      {mode === "prefs" ? (
        <div className="flex-1 overflow-y-auto no-scrollbar pt-10 flex flex-col gap-3.5 px-2 text-[12px]">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--md-sys-color-on-surface-variant)] mb-1.5">
              Source Priority
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {([["local_first", "Local"], ["embedded_first", "Embedded"], ["api_first", "Online"]] as const).map(([id, label]) => (
                <button
                  key={id}
                  onClick={() => updatePrefs({ lyricsPrefs: { ...lp, sourcePriority: id } })}
                  className={`h-8 rounded-full text-[11.5px] cursor-pointer ${
                    lp.sourcePriority === id
                      ? "bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] font-semibold"
                      : "bg-[var(--md-sys-color-surface-container-high)]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--md-sys-color-on-surface-variant)] mb-1.5">
              Text Alignment
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {(["left", "center", "right", "auto"] as const).map((a) => (
                <button
                  key={a}
                  onClick={() => updatePrefs({ lyricsPrefs: { ...lp, align: a } })}
                  className={`h-8 rounded-full text-[11.5px] capitalize cursor-pointer ${
                    lp.align === a
                      ? "bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] font-semibold"
                      : "bg-[var(--md-sys-color-surface-container-high)]"
                  }`}
                >
                  {a}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <span className="flex justify-between text-[var(--md-sys-color-on-surface-variant)]"><span>Font Size</span><span>{lp.fontSizePx}px</span></span>
            <M3Slider min={16} max={36} value={lp.fontSizePx} onChange={(v) => updatePrefs({ lyricsPrefs: { ...lp, fontSizePx: v } })} className="w-full" />
          </div>
          <div className="flex flex-col gap-1">
            <span className="flex justify-between text-[var(--md-sys-color-on-surface-variant)]"><span>Line Spacing</span><span>{lp.lineSpacing.toFixed(2)}</span></span>
            <M3Slider min={1.1} max={1.9} step={0.05} value={lp.lineSpacing} onChange={(v) => updatePrefs({ lyricsPrefs: { ...lp, lineSpacing: v } })} className="w-full" />
          </div>
          <div className="flex flex-col gap-1">
            <span className="flex justify-between text-[var(--md-sys-color-on-surface-variant)]"><span>Inactive Opacity</span><span>{Math.round(lp.inactiveDim * 100)}%</span></span>
            <M3Slider min={0.12} max={0.75} step={0.03} value={lp.inactiveDim} onChange={(v) => updatePrefs({ lyricsPrefs: { ...lp, inactiveDim: v } })} className="w-full" />
          </div>

          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--md-sys-color-on-surface-variant)] mb-1.5">
              Word Highlight Style
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {(["glow", "sweep", "fill", "pop"] as const).map((ws) => (
                <button
                  key={ws}
                  onClick={() => updatePrefs({ lyricsPrefs: { ...lp, wordHighlightStyle: ws } })}
                  className={`h-8 rounded-full text-[11px] capitalize cursor-pointer ${
                    (lp.wordHighlightStyle ?? "glow") === ws
                      ? "bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] font-semibold"
                      : "bg-[var(--md-sys-color-surface-container-high)]"
                  }`}
                >
                  {ws}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <span className="flex justify-between text-[var(--md-sys-color-on-surface-variant)]"><span>Immersive Auto-Hide</span><span>{lp.immersiveAutoHideSecs ?? 4}s</span></span>
            <M3Slider min={2} max={12} step={1} value={lp.immersiveAutoHideSecs ?? 4} onChange={(v) => updatePrefs({ lyricsPrefs: { ...lp, immersiveAutoHideSecs: v } })} className="w-full" />
          </div>

          {([["experimentalBlur", "Depth blur & ambient haze"], ["duetLayout", "Duet left/right layout"], ["showTranslations", "Show translations"], ["showRomanization", "Show romanization"], ["confirmOverwriteLrc", "Confirm before overwriting .lrc"]] as const).map(([key, label]) => (
            <div key={key} className="flex items-center justify-between py-1">
              <span>{label}</span>
              <M3ESwitch
                checked={Boolean(lp[key])}
                onChange={(v) => updatePrefs({ lyricsPrefs: { ...lp, [key]: v } })}
                ariaLabel={label}
              />
            </div>
          ))}
        </div>
      ) : mode === "search" ? (
        <div className="flex-1 flex flex-col min-h-0 overflow-hidden gap-2.5 pt-10">
          <div className="flex items-center gap-2 shrink-0">
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") void handleManualSearch(); }}
              placeholder="Artist + song title…"
              className="flex-1 h-9 px-3.5 rounded-full text-[12px] bg-[var(--md-sys-color-surface-container-highest)] text-[var(--md-sys-color-on-surface)] outline-none focus:ring-1 focus:ring-[var(--md-sys-color-primary)]"
            />
            <button
              onClick={() => void handleManualSearch()}
              disabled={searching}
              className="h-9 px-4 rounded-full text-[12px] font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] cursor-pointer disabled:opacity-60 inline-flex items-center gap-1.5"
            >
              {searching && <span className="w-3.5 h-3.5 border-2 border-current border-t-transparent rounded-full animate-spin" />}
              {searching ? "Finding…" : "Find"}
            </button>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={() => {
                setSearchMode("title");
                setSearchText(coreTitle || track.title);
              }}
              className={`h-7 px-3 rounded-full text-[11px] font-semibold cursor-pointer ${
                searchMode === "title"
                  ? "bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]"
                  : "bg-[var(--md-sys-color-surface-container-high)] opacity-75"
              }`}
            >
              Title Only
            </button>
            <button
              onClick={() => {
                setSearchMode("both");
                setSearchText(`${coreTitle || track.title} ${track.artist}`.trim());
              }}
              className={`h-7 px-3 rounded-full text-[11px] font-semibold cursor-pointer ${
                searchMode === "both"
                  ? "bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]"
                  : "bg-[var(--md-sys-color-surface-container-high)] opacity-75"
              }`}
            >
              Title + Artist
            </button>
          </div>
          {searchError && (
            <div className="p-3 rounded-2xl text-[12px] bg-[var(--md-sys-color-error-container)]/40 text-[var(--md-sys-color-error)] shrink-0">
              {searchError}
            </div>
          )}
          <div className="flex-1 overflow-y-auto no-scrollbar flex flex-col gap-1.5">
            {searching ? (
              <div className="h-40 flex flex-col items-center justify-center gap-2.5 text-[var(--md-sys-color-on-surface-variant)]">
                <span className="w-6 h-6 border-2 border-[var(--md-sys-color-primary)] border-t-transparent rounded-full animate-spin" />
                <span className="text-[12px]">Searching LRCLIB…</span>
              </div>
            ) : candidates.length > 0 ? (
              candidates.map((c) => (
                <button
                  key={`${c.id}-${c.trackName}-${c.artistName}`}
                  onClick={() => {
                    void applyLyricsMatch(track.id, c.syncedLyrics, c.plainLyrics, c.isInstrumental);
                    setMode("view");
                  }}
                  className="p-3 rounded-[var(--radius-md)] text-left bg-[var(--md-sys-color-surface-container)]/75 hover:bg-[var(--md-sys-color-primary-container)] hover:text-[var(--md-sys-color-on-primary-container)] transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-semibold truncate">{c.trackName}</span>
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full shrink-0 bg-[var(--md-sys-color-surface-container-highest)]">
                      {c.isInstrumental ? "INSTRUMENTAL" : c.hasSynced ? "SYNCED" : "PLAIN"}
                    </span>
                  </div>
                  <div className="text-[11px] opacity-75 truncate mt-0.5">
                    {c.artistName}{c.albumName ? ` · ${c.albumName}` : ""} · {formatTime(c.durationMs)}
                  </div>
                </button>
              ))
            ) : hasSearched && !searchError ? (
              <div className="p-6 text-center rounded-[var(--radius-md)] bg-[var(--md-sys-color-surface-container)]/60 text-[var(--md-sys-color-on-surface-variant)]">
                <p className="text-[13px] mb-3">No lyrics found on LRCLIB — try shortening the title or switch to Studio.</p>
                <button onClick={() => setMode("studio")} className="h-8 px-4 rounded-full text-[12px] font-semibold bg-[var(--md-sys-color-primary-container)] cursor-pointer">Open Studio</button>
              </div>
            ) : (
              <p className="text-[12px] text-[var(--md-sys-color-on-surface-variant)]/75 p-4 text-center">
                Type a song title above and press Enter.
              </p>
            )}
          </div>
        </div>
      ) : (
        /* Scrollbar-free Floating Lyrics — zero box, zero clipped glow, deep multi-stop edge dissolve */
        <div
          ref={scrollRef}
          onMouseEnter={() => setHoverReading(true)}
          onMouseLeave={() => setHoverReading(false)}
          className={`flex-1 overflow-y-auto overflow-x-hidden no-scrollbar lyrics-fade-mask lyrics-pane-transparent ${
            compact ? "px-6 py-20" : "px-10 md:px-14 py-28"
          } relative`}
        >
          {lyricsLoading ? (
            <div className="relative z-10 h-full flex flex-col items-center justify-center gap-2 text-[13px] text-[var(--md-sys-color-on-surface-variant)]">
              <span className="w-5 h-5 border-2 border-[var(--md-sys-color-primary)] border-t-transparent rounded-full animate-spin" />
              Loading lyrics…
            </div>
          ) : lyrics?.source === "instrumental" ? (
            <div className="relative z-10 h-full flex flex-col items-center justify-center text-center gap-3">
              <InstrumentalPulse isPlaying={playback.isPlaying} />
              <div className="font-display-expressive text-[24px] text-[var(--md-sys-color-on-surface)]">
                Instrumental
              </div>
            </div>
          ) : lyrics?.isSynced && lyrics.lines.length > 0 ? (
            <div className="relative z-10 flex flex-col gap-5 max-w-full">
              {lyrics.lines.map((line, i) => {
                const isActive = i === activeIdx;
                const dist = activeIdx >= 0 ? Math.abs(i - activeIdx) : 0;
                const isPast = activeIdx >= 0 && i < activeIdx;
                // Deep Gaussian progressive blur-fade (0px -> 1.5px -> 4.5-6px, clears smoothly on hover!)
                const blurPx =
                  !isActive && !hoverReading && !prefs.lowRamMode
                    ? dist === 1
                      ? 1.5
                      : Math.min(6.0, 4.5 + (dist - 2) * 0.75)
                    : 0;
                const distOpacity = hoverReading
                  ? isActive
                    ? 1
                    : 0.80
                  : isActive
                    ? 1
                    : dist === 1
                      ? 0.56
                      : Math.max(0.15, (isPast ? 0.28 : 0.34) - Math.max(0, dist - 2) * 0.06);
                const alignCls = lp.duetLayout
                  ? i % 2 === 1
                    ? "text-right origin-right pl-6"
                    : "text-left origin-left pr-6"
                  : lp.align === "center"
                    ? "text-center origin-center"
                    : lp.align === "right"
                      ? "text-right origin-right"
                      : "text-left origin-left";
                return (
                  <motion.button
                    key={`${i}-${line.timeMs}`}
                    ref={(el) => {
                      lineRefs.current[i] = el;
                    }}
                    dir={lp.align === "auto" ? "auto" : undefined}
                    onClick={() => void seek(Math.max(0, line.timeMs + (lyrics.offsetMs || 0)))}
                    animate={{
                      opacity: distOpacity,
                      scale: isActive ? 1.05 : 1,
                    }}
                    transition={{ type: "spring", stiffness: 280, damping: 28 }}
                    className={`${alignCls} w-full break-words cursor-pointer transition-[filter,color] duration-300 hover:opacity-100 focus:outline-none`}
                    style={{
                      fontSize: `${compact ? Math.max(16, lp.fontSizePx - 3) : Math.max(21, lp.fontSizePx)}px`,
                      lineHeight: lp.lineSpacing,
                      fontWeight: isActive ? 800 : 500,
                      filter: blurPx > 0 ? `blur(${blurPx.toFixed(1)}px)` : undefined,
                      textShadow:
                        isActive && lp.experimentalBlur && !prefs.lowRamMode
                          ? "0 0 24px color-mix(in srgb, var(--md-sys-color-primary) 52%, transparent)"
                          : undefined,
                      fontFamily: '"Google Sans Flex", "Noto Sans Tamil", "Nirmala UI", system-ui, sans-serif',
                      fontVariationSettings: isActive
                        ? '"wght" 820, "ROND" 100'
                        : '"wght" 480, "ROND" 100',
                      color: isActive
                        ? "var(--md-sys-color-on-surface)"
                        : "var(--md-sys-color-on-surface)",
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
                            <span key={wi} style={{ opacity: isActive ? (lit ? 1 : 0.45) : 1 }}>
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
                      <div className="text-[0.58em] font-normal opacity-75 mt-0.5">{line.romanization}</div>
                    )}
                    {lp.showTranslations && line.translation && (
                      <div className="text-[0.55em] font-normal opacity-65 mt-0.5 italic">{line.translation}</div>
                    )}
                  </motion.button>
                );
              })}
            </div>
          ) : lyrics?.plainText ? (
            <pre className="whitespace-pre-wrap font-sans text-[15px] leading-relaxed text-[var(--md-sys-color-on-surface)]/85">
              {lyrics.plainText}
            </pre>
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-center text-[var(--md-sys-color-on-surface-variant)]/75 gap-3">
              <Icon name="rounded_lyrics" className="w-10 h-10 opacity-45" />
              <p className="text-[13px]">No lyrics found yet.</p>
              <button
                onClick={() => setMode("search")}
                className="h-8 px-4 rounded-full text-[12px] font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] cursor-pointer"
              >
                Search LRCLIB
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
