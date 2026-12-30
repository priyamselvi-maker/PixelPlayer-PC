import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { usePlayerStore } from "../store/usePlayerStore";
import { artworkUrl, formatAudioChip, formatTime } from "../lib/utils";
import { Artwork } from "./Artwork";
import { WavySeekbar } from "./WavySeekbar";
import { WaveformSeekbar } from "./WaveformSeekbar";
import { M3Slider } from "./M3Slider";
import { LyricsPane } from "./LyricsPane";
import { AmbientLyricsBackdrop } from "./AmbientLyricsBackdrop";
import { AmbientMusicMotifs } from "./AmbientMusicMotifs";
import { AudioInfoSheet } from "./AudioInfoSheet";
import { ArtistPickerSheet } from "./ArtistPickerSheet";
import { ConnectDeviceSheet } from "./ConnectDeviceSheet";
import { CoverPickerModal } from "./CoverPickerModal";
import { Icon } from "./Icon";

/**
 * Android PixelPlayer-faithful Now Playing Overlay:
 * - Clean 3-column header (left collapse + "Now Playing", EMPTY center, right Devices / Queue / More)
 * - Horizontal sliding album cover carousel with subtle edge peeks
 * - Left-aligned Title/Artist row + single Lyrics toggle icon on the right
 * - Wavy/Waveform/Flat seekbar with tiny subtle borderless format line centered underneath
 * - Signature 3 chunky full-width rounded transport pills (Prev / Play-Pause / Next)
 * - Single soft rounded bottom action dock pill (Shuffle, Repeat, Favorite, Volume popover)
 * - ONE persistent GPU container so Lyrics opens/closes with zero unmount stutter at 60fps!
 */
export const NowPlayingOverlay: React.FC = () => {
  const {
    playerExpanded,
    setPlayerExpanded,
    tracks,
    playback,
    queueIds,
    playTrack,
    clearQueue,
    togglePlayback,
    seek,
    skipNext,
    skipPrevious,
    setVolume,
    toggleMute,
    toggleShuffle,
    cycleRepeat,
    toggleFavorite,
    showRemainingTime,
    toggleRemainingTime,
    playerCoverBackdrop,
    backdropBlurIntensity,
    queueOpen,
    setQueueOpen,
    setStandbyMode,
    setVisualizerScreenOpen,
    setImmersiveLyricsOpen,
    setEditingTrackId,
    setTransitionEditingTrackId,
    lyrics,
    setLibraryTab,
    setDetailView,
    setRoute,
    lastSkipDir,
    prefs,
    updatePrefs,
    abStartMs,
    abEndMs,
    setAbLoop,
    sleepTimerEndsAt,
    sleepEndOfTrack,
    setSleepTimerMinutes,
    addBookmark,
  } = usePlayerStore();

  const [showRightLyrics, setShowRightLyrics] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [audioInfoOpen, setAudioInfoOpen] = useState(false);
  const [devicesOpen, setDevicesOpen] = useState(false);
  const [coverPickerTrackId, setCoverPickerTrackId] = useState<number | null>(null);
  const [volumeOpen, setVolumeOpen] = useState(false);
  const [artistPicker, setArtistPicker] = useState<string[] | null>(null);
  const [doubleTapFeedback, setDoubleTapFeedback] = useState<{ side: "left" | "right"; id: number } | null>(null);
  const [heartPulse, setHeartPulse] = useState(0);
  const feedbackTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const track = tracks.find((t) => t.id === playback.trackId) ?? null;

  useEffect(() => {
    if (!playerExpanded) {
      setMoreOpen(false);
      setDevicesOpen(false);
      setVolumeOpen(false);
    }
  }, [playerExpanded]);

  const duration = playback.durationMs || track?.durationMs || 0;
  const artSrc = artworkUrl(track?.artHash, track?.artVersion);
  const chip = formatAudioChip(track);
  const layoutMode = prefs.playerLayoutMode ?? "immersive";
  const backdropMode = prefs.fullscreenBackdropMode ?? "ambient";
  const isClassic = layoutMode === "classic";
  const showAmbientBackdrop = backdropMode === "ambient" && playerCoverBackdrop && Boolean(artSrc);
  const cycleBackdrop = () => {
    const order: ("ambient" | "split" | "plain")[] = ["ambient", "split", "plain"];
    const next = order[(order.indexOf(backdropMode) + 1) % order.length];
    updatePrefs({ fullscreenBackdropMode: next });
  };
  const queueTracks = queueIds
    .map((id) => tracks.find((t) => t.id === id))
    .filter((t): t is NonNullable<typeof t> => Boolean(t));

  const handleCoverDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const isRight = e.clientX - rect.left >= rect.width / 2;
    const target = isRight
      ? Math.min(duration || playback.positionMs + 10_000, playback.positionMs + 10_000)
      : Math.max(0, playback.positionMs - 10_000);
    void seek(target);
    setDoubleTapFeedback({ side: isRight ? "right" : "left", id: Date.now() });
    if (feedbackTimer.current) clearTimeout(feedbackTimer.current);
    feedbackTimer.current = setTimeout(() => setDoubleTapFeedback(null), 550);
  };

  const handleArtistClick = () => {
    if (!track) return;
    const delims = prefs.artistDelimiters.split(/\s+/).filter((d) => d && d !== "feat.");
    let names = [track.artist];
    for (const d of delims) names = names.flatMap((n) => n.split(d));
    const clean = Array.from(new Set(names.map((n) => n.trim()).filter(Boolean)));
    if (clean.length > 1) {
      setArtistPicker(clean);
    } else {
      setPlayerExpanded(false);
      setLibraryTab("artists");
      setDetailView({ kind: "artist", artist: track.artist });
      setRoute("library");
    }
  };

  return (
    <AnimatePresence>
      {playerExpanded && track && (
        <motion.div
          key="now-playing-overlay"
          initial={{ y: "100%", opacity: 0.94 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: "100%", opacity: 0.92 }}
          transition={{ type: "spring", stiffness: 340, damping: 32, mass: 0.92 }}
          className="fixed inset-0 top-9 z-40 flex flex-col overflow-hidden bg-[var(--md-sys-color-background)] m3-surface-transition"
          onClick={() => {
            if (moreOpen) setMoreOpen(false);
            if (volumeOpen) setVolumeOpen(false);
          }}
        >
          {/* Ambient dynamic HCT album-art backdrop (only in Ambient backdrop mode) */}
          {showAmbientBackdrop && artSrc && (
            <div className="absolute inset-0 pointer-events-none overflow-hidden">
              <img
                src={artSrc}
                alt=""
                style={{
                  filter: `blur(${Math.round((backdropBlurIntensity / 100) * 95)}px) saturate(1.5)`,
                  opacity: 0.22 + (backdropBlurIntensity / 100) * 0.26,
                  transform: "scale(1.32) translateZ(0)",
                }}
                className="w-full h-full object-cover transition-all duration-500"
              />
              <div
                className="absolute inset-0"
                style={{
                  background:
                    "radial-gradient(circle at 50% 42%, transparent 0%, color-mix(in srgb, var(--md-sys-color-background) 78%, transparent) 88%)",
                }}
              />
            </div>
          )}

          {/* Full-window seamless lyrics aura & floating motifs (behind BOTH cover & lyrics — ZERO vertical clipping seam!) */}
          {!isClassic && showRightLyrics && !prefs.lowRamMode && backdropMode !== "plain" && (
            <div className="absolute inset-0 pointer-events-none overflow-hidden z-[1]">
              {prefs.lyricsPrefs.experimentalBlur && (
                <>
                  <div
                    className="absolute inset-0 transition-opacity duration-700"
                    style={{
                      background:
                        "radial-gradient(ellipse 64% 68% at 68% 50%, color-mix(in srgb, var(--md-sys-color-primary) 24%, transparent) 0%, color-mix(in srgb, var(--md-sys-color-tertiary) 13%, transparent) 44%, transparent 78%)",
                    }}
                  />
                  <AmbientLyricsBackdrop
                    active={Boolean(lyrics?.isSynced)}
                    className="absolute inset-0 w-full h-full opacity-90"
                  />
                </>
              )}
              <AmbientMusicMotifs
                active={Boolean(lyrics?.isSynced)}
                isPlaying={playback.isPlaying}
              />
            </div>
          )}

          {/* 1. Ultra-Minimal 3-Column Header (Center strictly EMPTY!) */}
          <div
            className="relative z-20 grid items-center px-7 pt-5 pb-2 shrink-0"
            style={{ gridTemplateColumns: "1fr auto 1fr" }}
          >
            {/* Left: Collapse + "Now Playing" */}
            <div className="flex items-center gap-2 justify-start">
              <button
                onClick={() => setPlayerExpanded(false)}
                className="w-10 h-10 rounded-full flex items-center justify-center text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-on-surface)]/10 transition-all active:scale-90 cursor-pointer"
                aria-label="Collapse player"
              >
                <Icon name="rounded_keyboard_arrow_down" className="w-6 h-6" />
              </button>
              <span className="text-[13px] font-semibold text-[var(--md-sys-color-on-surface)]/70 select-none">
                Now Playing
              </span>
            </div>

            {/* Center: Intentionally clean & empty */}
            <div />

            {/* Right: Layout Mode, Backdrop Mode, Devices, Queue, More */}
            <div className="flex items-center justify-end gap-1.5 relative">
              <button
                onClick={() => updatePrefs({ playerLayoutMode: isClassic ? "immersive" : "classic" })}
                className={`h-8 px-3 rounded-full hidden sm:inline-flex items-center gap-1.5 text-[11.5px] font-semibold transition-all active:scale-95 cursor-pointer ${
                  isClassic
                    ? "bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]"
                    : "bg-[var(--md-sys-color-surface-container-highest)]/70 text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]"
                }`}
                title="Switch Now Playing layout (Immersive / Classic Split)"
              >
                <span>{isClassic ? "Classic" : "Immersive"}</span>
              </button>
              <button
                onClick={cycleBackdrop}
                className="h-8 px-2.5 rounded-full hidden md:inline-flex items-center gap-1 text-[11px] font-semibold capitalize bg-[var(--md-sys-color-surface-container-highest)]/60 text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)] transition-all active:scale-95 cursor-pointer"
                title="Cycle backdrop mode (Ambient / Split / Plain)"
              >
                {backdropMode}
              </button>
              <button
                onClick={() => setDevicesOpen(true)}
                className="w-10 h-10 rounded-full flex items-center justify-center text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-on-surface)]/10 transition-all active:scale-90 cursor-pointer"
                title="Connect device"
              >
                <Icon name="rounded_headphones" className="w-5 h-5" />
              </button>
              <button
                onClick={() => setQueueOpen(!queueOpen)}
                className={`w-10 h-10 rounded-full flex items-center justify-center transition-all active:scale-90 cursor-pointer ${
                  queueOpen
                    ? "bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]"
                    : "text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-on-surface)]/10"
                }`}
                title="Next up"
              >
                <Icon name="rounded_queue_music" className="w-5 h-5" />
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setMoreOpen((v) => !v);
                }}
                className="w-10 h-10 rounded-full flex items-center justify-center text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-on-surface)]/10 transition-all active:scale-90 cursor-pointer"
                title="More actions"
              >
                <Icon name="rounded_more_vert" className="w-5 h-5" />
              </button>

              <AnimatePresence>
                {moreOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: -8, scale: 0.96 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -6, scale: 0.96 }}
                    transition={{ duration: 0.16 }}
                    onClick={(e) => e.stopPropagation()}
                    className="absolute right-0 top-12 w-56 rounded-[24px] p-2 bg-[var(--md-sys-color-surface-container-high)]/95 backdrop-blur-2xl border border-[var(--md-sys-color-outline-variant)]/20 shadow-2xl z-40 text-[13px] flex flex-col gap-0.5"
                  >
                    <button onClick={() => { setMoreOpen(false); setImmersiveLyricsOpen(true); }} className="h-9 px-3 rounded-full text-left flex items-center gap-2.5 hover:bg-[var(--md-sys-color-on-surface)]/8 cursor-pointer">
                      <Icon name="rounded_lyrics" className="w-4 h-4 opacity-75" />
                      Immersive Lyrics
                    </button>
                    <button onClick={() => { setMoreOpen(false); setStandbyMode(true); }} className="h-9 px-3 rounded-full text-left flex items-center gap-2.5 hover:bg-[var(--md-sys-color-on-surface)]/8 cursor-pointer">
                      <Icon name="rounded_timer" className="w-4 h-4 opacity-75" />
                      StandBy Mode (F11)
                    </button>
                    <button onClick={() => { setMoreOpen(false); setVisualizerScreenOpen(true); }} className="h-9 px-3 rounded-full text-left flex items-center gap-2.5 hover:bg-[var(--md-sys-color-on-surface)]/8 cursor-pointer">
                      <Icon name="rounded_monitoring" className="w-4 h-4 opacity-75" />
                      Visualizer
                    </button>
                    <button onClick={() => { setMoreOpen(false); setPlayerExpanded(false); setRoute("equalizer"); }} className="h-9 px-3 rounded-full text-left flex items-center gap-2.5 hover:bg-[var(--md-sys-color-on-surface)]/8 cursor-pointer">
                      <Icon name="rounded_surround_sound" className="w-4 h-4 opacity-75" />
                      Equalizer &amp; DSP
                    </button>
                    <button onClick={() => { setMoreOpen(false); setPlayerExpanded(false); setRoute("stats"); }} className="h-9 px-3 rounded-full text-left flex items-center gap-2.5 hover:bg-[var(--md-sys-color-on-surface)]/8 cursor-pointer">
                      <Icon name="rounded_download" className="w-4 h-4 opacity-75" />
                      Share Card PNG
                    </button>
                    <button onClick={() => { setMoreOpen(false); setEditingTrackId(track.id); }} className="h-9 px-3 rounded-full text-left flex items-center gap-2.5 hover:bg-[var(--md-sys-color-on-surface)]/8 cursor-pointer">
                      <Icon name="rounded_edit" className="w-4 h-4 opacity-75" />
                      Edit Tags &amp; Cover
                    </button>
                    <button onClick={() => { setMoreOpen(false); setCoverPickerTrackId(track.id); }} className="h-9 px-3 rounded-full text-left flex items-center gap-2.5 hover:bg-[var(--md-sys-color-on-surface)]/8 cursor-pointer">
                      <Icon name="rounded_album" className="w-4 h-4 opacity-75" />
                      Fetch Official Cover
                    </button>
                    <button onClick={() => { setMoreOpen(false); setTransitionEditingTrackId(track.id); }} className="h-9 px-3 rounded-full text-left flex items-center gap-2.5 hover:bg-[var(--md-sys-color-on-surface)]/8 cursor-pointer">
                      <Icon name="rounded_tune" className="w-4 h-4 opacity-75" />
                      Track Transition
                    </button>
                    <button onClick={() => { void addBookmark(track.id, `${track.title} @ ${formatTime(playback.positionMs)}`, playback.positionMs); setMoreOpen(false); }} className="h-9 px-3 rounded-full text-left flex items-center gap-2.5 hover:bg-[var(--md-sys-color-on-surface)]/8 cursor-pointer">
                      <Icon name="round_favorite_border" className="w-4 h-4 opacity-75" />
                      Save Bookmark
                    </button>
                    <button
                      onClick={() => {
                        const order: ("wavy" | "waveform" | "flat")[] = ["wavy", "waveform", "flat"];
                        const next = order[(order.indexOf(prefs.seekbarStyle) + 1) % order.length];
                        updatePrefs({ seekbarStyle: next });
                      }}
                      className="h-9 px-3 rounded-full text-left flex items-center justify-between hover:bg-[var(--md-sys-color-on-surface)]/8 cursor-pointer"
                    >
                      <span>Seekbar Style</span>
                      <span className="text-[11px] font-semibold capitalize text-[var(--md-sys-color-primary)]">{prefs.seekbarStyle}</span>
                    </button>
                    <div className="my-1 border-t border-[var(--md-sys-color-outline-variant)]/15" />
                    <button
                      onClick={() => {
                        if (abStartMs == null) setAbLoop(playback.positionMs, null);
                        else if (abEndMs == null) setAbLoop(abStartMs, Math.max(abStartMs + 500, playback.positionMs));
                        else setAbLoop(null, null);
                      }}
                      className="h-9 px-3 rounded-full text-left flex items-center justify-between hover:bg-[var(--md-sys-color-on-surface)]/8 cursor-pointer"
                    >
                      <span>A–B Loop</span>
                      <span className="text-[11px] font-semibold text-[var(--md-sys-color-primary)]">
                        {abStartMs == null ? "Off" : abEndMs == null ? `A ${formatTime(abStartMs)}` : "Active"}
                      </span>
                    </button>
                    <button
                      onClick={() => {
                        const cur = prefs.playbackSpeed;
                        const next = cur >= 2 ? 0.75 : Number((cur + 0.25).toFixed(2));
                        updatePrefs({ playbackSpeed: next });
                      }}
                      className="h-9 px-3 rounded-full text-left flex items-center justify-between hover:bg-[var(--md-sys-color-on-surface)]/8 cursor-pointer"
                    >
                      <span>Playback Speed</span>
                      <span className="text-[11px] font-semibold tabular-nums text-[var(--md-sys-color-primary)]">{prefs.playbackSpeed}x</span>
                    </button>
                    <button
                      onClick={() => {
                        if (sleepTimerEndsAt || sleepEndOfTrack) setSleepTimerMinutes(null, false);
                        else setSleepTimerMinutes(30, false);
                      }}
                      className="h-9 px-3 rounded-full text-left flex items-center justify-between hover:bg-[var(--md-sys-color-on-surface)]/8 cursor-pointer"
                    >
                      <span>Sleep Timer</span>
                      <span className="text-[11px] font-semibold text-[var(--md-sys-color-primary)]">
                        {sleepEndOfTrack ? "End" : sleepTimerEndsAt ? `${Math.max(1, Math.ceil((sleepTimerEndsAt - Date.now()) / 60000))}m` : "Off"}
                      </span>
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>

          {/* 2. CLASSIC SPLIT DESKTOP LAYOUT vs IMMERSIVE SEAMLESS LAYOUT */}
          {isClassic ? (
            <div className="relative z-10 flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[minmax(0,1.45fr)_minmax(290px,0.85fr)] gap-4 px-6 pb-6 pt-1 overflow-hidden">
              {/* Left Column: Hero Card + Synced Lyrics Card */}
              <div className="min-h-0 flex flex-col gap-4 overflow-hidden">
                <div
                  className="shrink-0 rounded-[28px] p-5 flex items-center gap-5 m3-surface-transition shadow-lg"
                  style={{
                    backgroundColor:
                      backdropMode === "plain"
                        ? "var(--md-sys-color-surface-container)"
                        : "color-mix(in srgb, var(--md-sys-color-primary-container) 34%, var(--md-sys-color-surface-container))",
                  }}
                >
                  <div
                    onDoubleClick={handleCoverDoubleClick}
                    className="w-[164px] h-[164px] shrink-0 rounded-[22px] overflow-hidden shadow-xl cursor-pointer bg-[var(--md-sys-color-surface-container-highest)]"
                    title="Double-click left/right to seek ±10s"
                  >
                    <Artwork
                      artHash={track.artHash}
                      artVersion={track.artVersion}
                      className="w-full h-full object-cover rounded-[22px]"
                      iconClassName="w-12 h-12"
                    />
                  </div>

                  <div className="min-w-0 flex-1 flex flex-col justify-center">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <h1 className="font-display-expressive text-[26px] leading-tight text-[var(--md-sys-color-on-surface)] truncate">
                          {track.title}
                        </h1>
                        <button
                          type="button"
                          onClick={handleArtistClick}
                          className="text-[14px] text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-primary)] truncate max-w-full cursor-pointer"
                        >
                          {track.artist}
                        </button>
                      </div>
                      <button
                        onClick={() => void toggleFavorite(track.id)}
                        className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 cursor-pointer ${
                          track.isFavorite
                            ? "text-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-primary)]/15"
                            : "text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-on-surface)]/10"
                        }`}
                        title="Favorite (L)"
                      >
                        <Icon name={track.isFavorite ? "round_favorite" : "round_favorite_border"} className="w-5 h-5" />
                      </button>
                    </div>

                    <div className="mt-3">
                      {prefs.seekbarStyle === "waveform" ? (
                        <WaveformSeekbar
                          trackId={track.id}
                          positionMs={playback.positionMs}
                          durationMs={duration}
                          seekEpoch={playback.seekEpoch}
                          onSeekCommit={(ms) => void seek(ms)}
                        />
                      ) : (
                        <WavySeekbar
                          trackId={track.id}
                          positionMs={playback.positionMs}
                          durationMs={duration}
                          isPlaying={playback.isPlaying}
                          seekEpoch={playback.seekEpoch}
                          onSeekCommit={(ms) => void seek(ms)}
                        />
                      )}
                      <div className="grid grid-cols-3 items-center mt-0.5 text-[11px] tabular-nums text-[var(--md-sys-color-on-surface-variant)]">
                        <span>{formatTime(playback.positionMs)}</span>
                        <button
                          onClick={() => setAudioInfoOpen(true)}
                          className="text-center font-medium opacity-75 hover:opacity-100 hover:text-[var(--md-sys-color-primary)] cursor-pointer truncate"
                        >
                          {chip || ""}
                        </button>
                        <button onClick={toggleRemainingTime} className="text-right cursor-pointer">
                          {showRemainingTime ? `-${formatTime(Math.max(0, duration - playback.positionMs))}` : formatTime(duration)}
                        </button>
                      </div>
                    </div>

                    {/* Weighted 3-pill transport */}
                    <div className="mt-3 flex items-center gap-2">
                      <button
                        onClick={() => void skipPrevious()}
                        className="h-11 flex-1 rounded-full bg-[var(--md-sys-color-secondary-container)]/85 hover:bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)] flex items-center justify-center cursor-pointer"
                        aria-label="Previous"
                      >
                        <Icon name="rounded_skip_previous_filled" className="w-6 h-6" />
                      </button>
                      <button
                        onClick={() => void togglePlayback()}
                        className="h-11 flex-[1.45] rounded-full bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] flex items-center justify-center cursor-pointer shadow-md hover:brightness-110"
                        aria-label={playback.isPlaying ? "Pause" : "Play"}
                      >
                        <Icon name={playback.isPlaying ? "rounded_pause_filled" : "rounded_play_arrow_filled"} className="w-6 h-6" />
                      </button>
                      <button
                        onClick={() => void skipNext()}
                        className="h-11 flex-1 rounded-full bg-[var(--md-sys-color-secondary-container)]/85 hover:bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)] flex items-center justify-center cursor-pointer"
                        aria-label="Next"
                      >
                        <Icon name="rounded_skip_next_filled" className="w-6 h-6" />
                      </button>
                    </div>
                  </div>

                  {/* Vertical M3E Volume slider on right edge of Classic hero card */}
                  <div className="hidden sm:flex flex-col items-center justify-between h-[156px] w-9 py-1.5 rounded-full bg-[var(--md-sys-color-surface-container-highest)]/65 shrink-0">
                    <span className="text-[9.5px] font-bold tabular-nums opacity-75">
                      {playback.isMuted ? "0" : Math.round(playback.volume * 100)}
                    </span>
                    <div className="relative h-24 w-4 flex items-center justify-center">
                      <div className="-rotate-90 w-24 flex items-center">
                        <M3Slider
                          min={0}
                          max={1}
                          step={0.01}
                          value={playback.isMuted ? 0 : playback.volume}
                          onChange={(v) => void setVolume(v)}
                          className="w-24"
                        />
                      </div>
                    </div>
                    <button onClick={() => void toggleMute()} className="cursor-pointer opacity-80 hover:opacity-100" title="Mute (M)">
                      <Icon name="rounded_volume_down" className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Bottom-Left Synced Lyrics Card */}
                <div
                  className="flex-1 min-h-0 rounded-[28px] overflow-hidden m3-surface-transition"
                  style={{
                    backgroundColor:
                      backdropMode === "plain"
                        ? "var(--md-sys-color-surface-container-low)"
                        : "color-mix(in srgb, var(--md-sys-color-surface-container) 82%, transparent)",
                  }}
                >
                  <LyricsPane />
                </div>
              </div>

              {/* Right Column: Persistent Docked Next Up Queue Panel */}
              <div className="hidden lg:flex flex-col min-h-0 rounded-[28px] bg-[var(--md-sys-color-surface-container)]/85 border border-[var(--md-sys-color-outline-variant)]/15 overflow-hidden m3-surface-transition">
                <div className="px-5 pt-4 pb-3 flex items-center justify-between gap-2 border-b border-[var(--md-sys-color-outline-variant)]/12 shrink-0">
                  <div>
                    <h2 className="font-display-expressive text-[18px] leading-tight text-[var(--md-sys-color-on-surface)]">
                      Next Up
                    </h2>
                    <span className="text-[11px] opacity-65">{queueTracks.length} queued</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => void toggleShuffle()}
                      className={`w-8 h-8 rounded-full flex items-center justify-center cursor-pointer ${
                        playback.shuffle
                          ? "bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]"
                          : "text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-on-surface)]/10"
                      }`}
                      title="Shuffle (Ctrl+S)"
                    >
                      <Icon name="rounded_shuffle" className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => void cycleRepeat()}
                      className={`w-8 h-8 rounded-full flex items-center justify-center cursor-pointer ${
                        playback.repeatMode !== "off"
                          ? "bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]"
                          : "text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-on-surface)]/10"
                      }`}
                      title={`Repeat: ${playback.repeatMode} (Ctrl+R)`}
                    >
                      <Icon name={playback.repeatMode === "one" ? "rounded_repeat_one" : "rounded_repeat"} className="w-4 h-4" />
                    </button>
                    {queueTracks.length > 0 && (
                      <button
                        onClick={() => clearQueue()}
                        className="w-8 h-8 rounded-full flex items-center justify-center text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-error)] hover:bg-[var(--md-sys-color-error-container)]/35 cursor-pointer"
                        title="Clear queue"
                      >
                        <Icon name="rounded_delete" className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
                <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar p-2.5 flex flex-col gap-1">
                  {queueTracks.map((qt, qi) => {
                    const active = qt.id === track.id;
                    return (
                      <button
                        key={`${qt.id}-${qi}`}
                        onClick={() => void playTrack(qt.id, queueIds)}
                        className={`w-full flex items-center gap-3 px-2.5 py-2 rounded-full text-left transition-all cursor-pointer ${
                          active
                            ? "bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] shadow-sm"
                            : "hover:bg-[var(--md-sys-color-on-surface)]/7 text-[var(--md-sys-color-on-surface)]"
                        }`}
                      >
                        <Artwork artHash={qt.artHash} artVersion={qt.artVersion} className="w-10 h-10 rounded-[12px] shrink-0" />
                        <div className="min-w-0 flex-1">
                          <div className="text-[13px] font-semibold truncate leading-tight">{qt.title}</div>
                          <div className="text-[11px] opacity-70 truncate leading-tight mt-0.5">{qt.artist}</div>
                        </div>
                        <span className="text-[10.5px] tabular-nums opacity-60 pr-1 shrink-0">{formatTime(qt.durationMs)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : (
          <div className="relative z-10 flex-1 min-h-0 flex items-center justify-center px-8 pb-7 pt-1 overflow-hidden">
            {/* Persistent Player Column */}
            <motion.div
              layout={false}
              animate={{
                width: showRightLyrics ? "46%" : "100%",
                maxWidth: showRightLyrics ? 460 : 520,
              }}
              transition={{ type: "spring", stiffness: 280, damping: 32, mass: 0.9 }}
              className="shrink-0 flex flex-col items-center justify-center min-h-0 h-full"
            >
              {/* Single Clean Centered Active Album Cover (zero side peeks at rest!) */}
              <div className="relative w-full flex items-center justify-center mb-7 shrink-0">
                {/* Warm HCT Ambient Glow pulsing softly behind cover when playing */}
                <motion.div
                  animate={{
                    opacity: playback.isPlaying && !prefs.lowRamMode ? 0.42 : 0.14,
                    scale: playback.isPlaying ? 1.06 : 0.92,
                  }}
                  transition={{ type: "spring", stiffness: 200, damping: 28 }}
                  className="pointer-events-none absolute w-[min(350px,40vh)] aspect-square rounded-[44px]"
                  style={{
                    background: "var(--md-sys-color-primary)",
                    filter: "blur(56px)",
                  }}
                />

                <div
                  onDoubleClick={handleCoverDoubleClick}
                  title="Double-click left/right to seek ±10s"
                  className="relative w-[min(370px,42vh)] aspect-square shrink-0 cursor-pointer select-none z-10"
                >
                  <AnimatePresence mode="popLayout" initial={false} custom={lastSkipDir}>
                    <motion.div
                      key={track.id}
                      custom={lastSkipDir}
                      variants={{
                        enter: (dir: number) => ({
                          x: dir * 96,
                          opacity: 0,
                          scale: 0.88,
                          transition: { type: "spring", stiffness: 320, damping: 28, mass: 0.9 },
                        }),
                        exit: (dir: number) => ({
                          x: dir * -96,
                          opacity: 0,
                          scale: 0.88,
                          transition: { duration: 0.16, ease: "easeOut" },
                        }),
                      }}
                      initial="enter"
                      animate={{
                        x: 0,
                        opacity: 1,
                        scale: playback.isPlaying ? 1 : 0.93,
                        boxShadow: playback.isPlaying
                          ? "0 28px 66px rgba(0, 0, 0, 0.50)"
                          : "0 12px 28px rgba(0, 0, 0, 0.24)",
                      }}
                      exit="exit"
                      transition={{ type: "spring", stiffness: 310, damping: 28, mass: 0.92 }}
                      className="absolute inset-0 rounded-[28px] overflow-hidden bg-[var(--md-sys-color-surface-container-highest)]"
                    >
                        <Artwork
                          artHash={track.artHash}
                          artVersion={track.artVersion}
                          className="w-full h-full object-cover rounded-[28px]"
                          iconClassName="w-20 h-20"
                        />
                    </motion.div>
                  </AnimatePresence>

                  <AnimatePresence>
                    {doubleTapFeedback && (
                      <motion.div
                        key={doubleTapFeedback.id}
                        initial={{ opacity: 0, scale: 0.72 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 1.12 }}
                        className={`absolute inset-y-0 ${
                          doubleTapFeedback.side === "left" ? "left-0 rounded-l-[28px]" : "right-0 rounded-r-[28px]"
                        } w-1/2 bg-black/35 backdrop-blur-[2px] flex items-center justify-center text-white text-[18px] font-bold pointer-events-none`}
                      >
                        {doubleTapFeedback.side === "left" ? "−10s" : "+10s"}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </div>

              {/* Left-Aligned Title/Artist Row + Single Lyrics Icon Button */}
              <div className="w-full flex items-center justify-between gap-3 mb-4 px-1">
                <div className="min-w-0 flex-1 text-left">
                  <div className={`inline-flex items-center gap-1.5 max-w-full ${prefs.marqueeTitles && track.title.length > 26 ? "pp-marquee-wrap" : "overflow-hidden"}`}>
                    <h1
                      className={`font-display-expressive text-[26px] sm:text-[30px] text-[var(--md-sys-color-on-surface)] ${
                        prefs.marqueeTitles && track.title.length > 26 ? "pp-marquee-text" : "truncate"
                      }`}
                    >
                      {track.title}
                    </h1>
                    {track.isExplicit && (
                      <span className="inline-flex items-center justify-center w-4 h-4 rounded-[4px] bg-[var(--md-sys-color-on-surface-variant)]/25 text-[10px] font-bold shrink-0">
                        E
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={handleArtistClick}
                    className="block text-left text-[15px] text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-primary)] transition-colors truncate max-w-full mt-0.5 cursor-pointer"
                  >
                    {track.artist}
                  </button>
                </div>

                <button
                  onClick={() => setShowRightLyrics((v) => !v)}
                  className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 transition-all active:scale-90 cursor-pointer ${
                    showRightLyrics
                      ? "bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] shadow-md"
                      : "bg-[var(--md-sys-color-surface-container-highest)]/70 text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-primary-container)]"
                  }`}
                  title={showRightLyrics ? "Hide Lyrics" : "Show Lyrics"}
                >
                  <Icon name="rounded_lyrics" className="w-5 h-5" />
                </button>
              </div>

              {/* Seekbar + Subtle Centered Audio Format Line Underneath */}
              <div className="w-full px-1 mb-5">
                {prefs.seekbarStyle === "waveform" ? (
                  <WaveformSeekbar
                    trackId={track.id}
                    positionMs={playback.positionMs}
                    durationMs={duration}
                    seekEpoch={playback.seekEpoch}
                    onSeekCommit={(ms) => void seek(ms)}
                  />
                ) : (
                  <WavySeekbar
                    trackId={track.id}
                    positionMs={playback.positionMs}
                    durationMs={duration}
                    isPlaying={playback.isPlaying}
                    seekEpoch={playback.seekEpoch}
                    onSeekCommit={(ms) => void seek(ms)}
                  />
                )}
                <div className="grid grid-cols-3 items-center mt-1 text-[11.5px] tabular-nums text-[var(--md-sys-color-on-surface-variant)]">
                  <span className="text-left">{formatTime(playback.positionMs)}</span>
                  <button
                    onClick={() => setAudioInfoOpen(true)}
                    className="text-center text-[10.5px] font-medium opacity-65 hover:opacity-100 hover:text-[var(--md-sys-color-primary)] transition-colors cursor-pointer truncate"
                    title="Audio details & Equalizer"
                  >
                    {chip || ""}
                  </button>
                  <button
                    onClick={toggleRemainingTime}
                    className="text-right cursor-pointer hover:text-[var(--md-sys-color-on-surface)]"
                  >
                    {showRemainingTime ? `-${formatTime(Math.max(0, duration - playback.positionMs))}` : formatTime(duration)}
                  </button>
                </div>
              </div>

              {/* Signature Android Weighted 3-Pill Transport Morph (Play ↔ Pause width + radius + tonal color!) */}
              <div className="w-full flex items-center gap-2.5 px-1 mb-4">
                <motion.button
                  whileTap={{ scale: 0.92, borderRadius: "16px" }}
                  animate={{ flexGrow: playback.isPlaying ? 1.15 : 0.88 }}
                  transition={{ type: "spring", stiffness: 420, damping: 28 }}
                  onClick={() => void skipPrevious()}
                  className="h-[62px] flex-1 basis-0 rounded-full bg-[var(--md-sys-color-secondary-container)]/88 hover:bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)] flex items-center justify-center cursor-pointer shadow-sm"
                  aria-label="Previous track"
                >
                  <Icon name="rounded_skip_previous_filled" className="w-7 h-7" />
                </motion.button>

                <motion.button
                  whileTap={{ scale: 0.92 }}
                  animate={{
                    flexGrow: playback.isPlaying ? 0.92 : 1.48,
                    borderRadius: playback.isPlaying ? "18px" : "9999px",
                  }}
                  transition={{ type: "spring", stiffness: 420, damping: 26 }}
                  onClick={() => void togglePlayback()}
                  className={`h-[62px] flex-1 basis-0 flex items-center justify-center cursor-pointer shadow-md transition-colors duration-250 ${
                    playback.isPlaying
                      ? "bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]"
                      : "bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-on-tertiary-container)]"
                  }`}
                  aria-label={playback.isPlaying ? "Pause" : "Play"}
                >
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.span
                      key={playback.isPlaying ? "pause" : "play"}
                      initial={{ scale: 0.55, opacity: 0, rotate: -20 }}
                      animate={{ scale: 1, opacity: 1, rotate: 0 }}
                      exit={{ scale: 0.55, opacity: 0, rotate: 20 }}
                      transition={{ type: "spring", stiffness: 520, damping: 26 }}
                      className="inline-flex items-center justify-center"
                    >
                      <Icon
                        name={playback.isPlaying ? "rounded_pause_filled" : "rounded_play_arrow_filled"}
                        className="w-8 h-8"
                      />
                    </motion.span>
                  </AnimatePresence>
                </motion.button>

                <motion.button
                  whileTap={{ scale: 0.92, borderRadius: "16px" }}
                  animate={{ flexGrow: playback.isPlaying ? 1.15 : 0.88 }}
                  transition={{ type: "spring", stiffness: 420, damping: 28 }}
                  onClick={() => void skipNext()}
                  className="h-[62px] flex-1 basis-0 rounded-full bg-[var(--md-sys-color-secondary-container)]/88 hover:bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)] flex items-center justify-center cursor-pointer shadow-sm"
                  aria-label="Next track"
                >
                  <Icon name="rounded_skip_next_filled" className="w-7 h-7" />
                </motion.button>
              </div>

              {/* Single Rounded Bottom Action Dock Pill (Shuffle, Repeat, Favorite, Volume Popover) */}
              <div className="relative w-full max-w-[340px]">
                <div className="h-12 rounded-full bg-[var(--md-sys-color-surface-container-highest)]/65 backdrop-blur-md flex items-center justify-evenly px-3 shadow-xs">
                  <button
                    onClick={() => void toggleShuffle()}
                    className={`w-10 h-9 rounded-full flex items-center justify-center transition-all active:scale-90 cursor-pointer ${
                      playback.shuffle
                        ? "bg-[var(--md-sys-color-primary)]/20 text-[var(--md-sys-color-primary)]"
                        : "text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]"
                    }`}
                    title="Shuffle"
                  >
                    <Icon name="rounded_shuffle" className="w-5 h-5" />
                  </button>

                  <button
                    onClick={() => void cycleRepeat()}
                    className={`w-10 h-9 rounded-full flex items-center justify-center transition-all active:scale-90 cursor-pointer ${
                      playback.repeatMode !== "off"
                        ? "bg-[var(--md-sys-color-primary)]/20 text-[var(--md-sys-color-primary)]"
                        : "text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]"
                    }`}
                    title={`Repeat: ${playback.repeatMode}`}
                  >
                    <Icon name={playback.repeatMode === "one" ? "rounded_repeat_one" : "rounded_repeat"} className="w-5 h-5" />
                  </button>

                  <motion.button
                    key={heartPulse}
                    whileTap={{ scale: 0.85 }}
                    animate={heartPulse > 0 ? { scale: [1, 1.28, 1] } : undefined}
                    transition={{ type: "spring", stiffness: 520, damping: 20 }}
                    onClick={() => {
                      setHeartPulse((n) => n + 1);
                      void toggleFavorite(track.id);
                    }}
                    className={`w-10 h-9 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                      track.isFavorite
                        ? "bg-[var(--md-sys-color-primary)]/20 text-[var(--md-sys-color-primary)]"
                        : "text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]"
                    }`}
                    title="Favorite"
                  >
                    <Icon name={track.isFavorite ? "round_favorite" : "round_favorite_border"} className="w-5 h-5" />
                  </motion.button>

                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setVolumeOpen((v) => !v);
                    }}
                    className={`w-10 h-9 rounded-full flex items-center justify-center transition-all active:scale-90 cursor-pointer ${
                      volumeOpen
                        ? "bg-[var(--md-sys-color-primary)]/20 text-[var(--md-sys-color-primary)]"
                        : "text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]"
                    }`}
                    title="Volume"
                  >
                    <Icon name="rounded_volume_down" className="w-5 h-5" />
                  </button>
                </div>

                {/* Compact floating Volume popover */}
                <AnimatePresence>
                  {volumeOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: 8, scale: 0.94 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 6, scale: 0.94 }}
                      transition={{ duration: 0.14 }}
                      onClick={(e) => e.stopPropagation()}
                      className="absolute bottom-14 right-0 w-56 rounded-full px-4 py-2.5 bg-[var(--md-sys-color-surface-container-high)]/95 backdrop-blur-xl shadow-2xl border border-[var(--md-sys-color-outline-variant)]/20 flex items-center gap-2.5"
                    >
                      <button onClick={() => void toggleMute()} className="cursor-pointer opacity-80">
                        <Icon name="rounded_volume_down" className="w-4 h-4" />
                      </button>
                      <M3Slider
                        min={0}
                        max={1}
                        step={0.01}
                        value={playback.isMuted ? 0 : playback.volume}
                        onChange={(v) => void setVolume(v)}
                        className="flex-1"
                      />
                      <span className="text-[11px] tabular-nums w-8 text-right font-semibold">
                        {playback.isMuted ? "0%" : `${Math.round(playback.volume * 100)}%`}
                      </span>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </motion.div>

            {/* Persistent Right Lyrics Column: Smooth GPU slide + opacity glide (zero box, zero clipped glow!) */}
            <motion.div
              initial={false}
              animate={{
                width: showRightLyrics ? "52%" : "0%",
                opacity: showRightLyrics ? 1 : 0,
                marginLeft: showRightLyrics ? 20 : 0,
                x: showRightLyrics ? 0 : 28,
              }}
              transition={{ type: "spring", stiffness: 280, damping: 32, mass: 0.9 }}
              className={`h-full max-w-[600px] min-w-0 bg-transparent border-0 shadow-none ${
                showRightLyrics ? "overflow-visible" : "overflow-hidden"
              }`}
              style={{ pointerEvents: showRightLyrics ? "auto" : "none" }}
            >
              <div className="w-full h-full min-w-[360px] bg-transparent border-0 shadow-none">
                <LyricsPane />
              </div>
            </motion.div>
          </div>
          )}

          <AudioInfoSheet open={audioInfoOpen} onClose={() => setAudioInfoOpen(false)} track={track} />
          <ConnectDeviceSheet open={devicesOpen} onClose={() => setDevicesOpen(false)} />
          <CoverPickerModal trackId={coverPickerTrackId} onClose={() => setCoverPickerTrackId(null)} />
          <ArtistPickerSheet
            open={artistPicker != null}
            artists={artistPicker ?? []}
            onClose={() => setArtistPicker(null)}
          />
        </motion.div>
      )}
    </AnimatePresence>
  );
};
