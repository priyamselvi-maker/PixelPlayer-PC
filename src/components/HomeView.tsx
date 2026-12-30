import React, { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { motion } from "framer-motion";
import { open } from "@tauri-apps/plugin-dialog";
import { usePlayerStore } from "../store/usePlayerStore";
import type { HomeSectionId, Track } from "../lib/types";
import { formatTime } from "../lib/utils";
import { Artwork } from "./Artwork";
import { Icon } from "./Icon";

interface ListeningStatsSummary {
  totalPlays: number;
  totalMinutes: number;
  uniqueTracks: number;
  streakDays: number;
  topTracks: { name: string; subtitle: string; plays: number }[];
}

/** Organic SVG clipPaths for Android PixelPlayer's Cosmic Swirl collage */
const CloverMask: React.FC<{ artHash: string | null; className?: string }> = ({ artHash, className = "" }) => (
  <div
    className={`relative overflow-hidden shadow-xl ${className}`}
    style={{
      borderRadius: "38% 62% 52% 48% / 48% 36% 64% 52%",
    }}
  >
    <Artwork artHash={artHash} className="w-full h-full rounded-none" iconClassName="w-10 h-10" />
  </div>
);

const CookieMask: React.FC<{ artHash: string | null; className?: string }> = ({ artHash, className = "" }) => (
  <div
    className={`relative overflow-hidden shadow-xl ${className}`}
    style={{
      clipPath:
        "polygon(50% 0%,63% 10%,79% 8%,86% 24%,99% 35%,94% 51%,99% 68%,85% 78%,77% 93%,61% 90%,49% 100%,36% 90%,20% 93%,13% 78%,0% 66%,5% 50%,0% 34%,14% 23%,21% 8%,37% 10%)",
    }}
  >
    <Artwork artHash={artHash} className="w-full h-full rounded-none" iconClassName="w-10 h-10" />
  </div>
);

export const HomeView: React.FC = () => {
  const {
    tracks,
    recentlyPlayedIds,
    bookmarks,
    deleteBookmark,
    playTrack,
    seek,
    playback,
    addFolderAndScan,
    isScanning,
    setRoute,
    prefs,
    showToast,
  } = usePlayerStore();

  const [stats, setStats] = useState<ListeningStatsSummary | null>(null);
  const [dailyExpanded, setDailyExpanded] = useState(false);

  useEffect(() => {
    void invoke<ListeningStatsSummary>("get_listening_stats", { range: "365d" })
      .then(setStats)
      .catch(() => setStats(null));
  }, [recentlyPlayedIds.length]);

  const trackMap = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);

  const recentlyPlayedTracks = useMemo(() => {
    const ordered: Track[] = [];
    for (const id of recentlyPlayedIds) {
      const t = trackMap.get(id);
      if (t) ordered.push(t);
    }
    if (ordered.length > 0) return ordered.slice(0, 8);
    return [...tracks].sort((a, b) => (b.lastPlayedAt ?? b.dateAdded) - (a.lastPlayedAt ?? a.dateAdded)).slice(0, 8);
  }, [recentlyPlayedIds, trackMap, tracks]);

  // Deterministic Daily Mix
  const dailyMixTracks = useMemo(() => {
    if (tracks.length === 0) return [];
    const daySeed = Math.floor(Date.now() / 86_400_000);
    const pseudo = (id: number) => Math.sin(id * 12.9898 + daySeed * 78.233) * 43758.5453 % 1;
    return [...tracks].sort((a, b) => pseudo(a.id) - pseudo(b.id)).slice(0, 20);
  }, [tracks]);

  // Unique covers for Cosmic Swirl organic shapes
  const swirlCovers = useMemo(() => {
    const seen = new Set<string>();
    const out: (string | null)[] = [];
    for (const t of tracks) {
      if (t.artHash && !seen.has(t.artHash)) {
        seen.add(t.artHash);
        out.push(t.artHash);
        if (out.length >= 4) break;
      }
    }
    while (out.length < 4) out.push(tracks[out.length]?.artHash ?? null);
    return out;
  }, [tracks]);

  const handlePickFolder = async () => {
    const selected = await open({ directory: true, multiple: false, title: "Select Music Folder" });
    if (typeof selected === "string" && selected.length > 0) {
      await addFolderAndScan(selected);
    }
  };

  const shuffleDaily = () => {
    if (dailyMixTracks.length === 0) return;
    const ids = [...dailyMixTracks].sort(() => Math.random() - 0.5).map((t) => t.id);
    void playTrack(ids[0], ids);
    showToast("Shuffling Daily Mix");
  };

  const hidden = new Set(prefs.homeSectionsHidden);
  const showSection = (id: HomeSectionId) => !hidden.has(id);

  if (tracks.length === 0) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-8 text-center">
        <motion.div
          initial={{ scale: 0.92, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: "spring", stiffness: 360, damping: 28 }}
          className="max-w-md rounded-[32px] p-10 bg-[var(--md-sys-color-surface-container)] m3-surface-transition shadow-xl"
        >
          <div className="w-20 h-20 mx-auto mb-6 rounded-[24px] flex items-center justify-center bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] m3-surface-transition">
            <Icon name="rounded_library_music" className="w-10 h-10" />
          </div>
          <h1 className="font-display-expressive text-[34px] text-[var(--md-sys-color-on-surface)] mb-2">
            Your Mix
          </h1>
          <p className="text-[14px] text-[var(--md-sys-color-on-surface-variant)] leading-relaxed mb-7">
            Add a music folder to generate your Daily Mix, Cosmic Swirl collage, and dynamic HCT colors.
          </p>
          <button
            onClick={() => void handlePickFolder()}
            disabled={isScanning}
            className="inline-flex items-center gap-2.5 h-12 px-7 rounded-full bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] font-semibold text-[14px] hover:brightness-110 active:scale-[0.96] transition-all cursor-pointer disabled:opacity-60"
          >
            <Icon name="rounded_create_new_folder" className="w-5 h-5" />
            {isScanning ? "Scanning…" : "Choose Music Folder"}
          </button>
        </motion.div>
      </div>
    );
  }

  const totalMins = stats?.totalMinutes ?? 0;
  const hrs = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  const avgPerDay = Math.max(0, Math.round((stats?.totalPlays ?? 0) / Math.max(1, stats?.streakDays ?? 1)));
  const visibleDaily = dailyExpanded ? dailyMixTracks : dailyMixTracks.slice(0, 4);

  return (
    <div className="h-full overflow-y-auto no-scrollbar px-7 pt-5 pb-36">
      <div className="max-w-5xl mx-auto">
        {/* 1. Minimal Hero Header + Animated Cosmic Swirl Organic Collage */}
        <section className="relative flex items-center justify-between gap-6 min-h-[168px] mb-6 pt-2">
          <div className="relative z-10 flex flex-col items-start">
            <div className="flex items-center gap-4">
              <h1 className="font-display-expressive text-[58px] sm:text-[68px] leading-[0.86] text-[var(--md-sys-color-on-surface)] tracking-[-0.03em]">
                <span className="block">Your</span>
                <span className="block text-[var(--md-sys-color-primary)]">Mix</span>
              </h1>
              <motion.button
                whileTap={{ scale: 0.9 }}
                onClick={shuffleDaily}
                className="w-12 h-12 rounded-full active:rounded-2xl flex items-center justify-center bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] shadow-lg hover:brightness-110 transition-all cursor-pointer shrink-0 mt-1"
                title="Shuffle Your Mix"
              >
                <Icon name="rounded_shuffle" className="w-5 h-5" />
              </motion.button>
            </div>
            <p className="text-[13.5px] font-medium text-[var(--md-sys-color-on-surface-variant)] mt-2.5">
              Today&apos;s mix for you
            </p>
          </div>

          {/* Floating Organic Cosmic Swirl Collage (60fps GPU transform) */}
          {!prefs.lowRamMode && (
            <div className="hidden md:block relative flex-1 h-[156px] max-w-[380px] pointer-events-none select-none">
              <div className="absolute left-6 top-5 w-[76px] h-[76px] cosmic-float">
                <Artwork artHash={swirlCovers[0]} className="w-full h-full rounded-full shadow-xl" iconClassName="w-8 h-8" />
              </div>
              <div className="absolute left-[118px] top-0 w-[86px] h-[86px] rotate-12">
                <CloverMask artHash={swirlCovers[1]} className="w-full h-full cosmic-float" />
              </div>
              <div className="absolute left-[220px] top-8 w-[80px] h-[80px] cosmic-spin">
                <CookieMask artHash={swirlCovers[2]} className="w-full h-full" />
              </div>
              <div className="absolute left-[146px] top-[92px] w-[62px] h-[62px] -rotate-12 cosmic-float">
                <Artwork artHash={swirlCovers[3]} className="w-full h-full rounded-[20px] shadow-xl" iconClassName="w-7 h-7" />
              </div>
            </div>
          )}
        </section>

        {/* 2. Single Unified DAILY MIX Playable Card */}
        {showSection("smart_mixes") && dailyMixTracks.length > 0 && (
          <section
            className="mb-7 rounded-[28px] overflow-hidden shadow-lg m3-surface-transition"
            style={{
              backgroundColor:
                "color-mix(in srgb, var(--md-sys-color-primary-container) 34%, var(--md-sys-color-surface-container))",
            }}
          >
            {/* Vibrant HCT-tinted Gradient Header Band */}
            <div
              className="px-6 pt-5 pb-4 mb-2 flex items-center justify-between gap-4"
              style={{
                background:
                  "linear-gradient(125deg, color-mix(in srgb, var(--md-sys-color-primary) 26%, transparent) 0%, color-mix(in srgb, var(--md-sys-color-tertiary) 14%, transparent) 55%, transparent 100%)",
              }}
            >
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="font-display-expressive text-[24px] tracking-tight text-[var(--md-sys-color-on-surface)]">
                    DAILY MIX
                  </h2>
                </div>
                <p className="text-[12px] font-medium text-[var(--md-sys-color-on-surface-variant)] mt-0.5">
                  Based on History · {dailyMixTracks.length} tracks
                </p>
              </div>
              <div className="flex items-center -space-x-2.5 shrink-0">
                {swirlCovers.slice(0, 3).map((h, i) => (
                  <Artwork
                    key={i}
                    artHash={h}
                    className="w-9 h-9 rounded-full ring-2 ring-[var(--md-sys-color-surface-container)] shadow-md"
                    iconClassName="w-4 h-4"
                  />
                ))}
              </div>
            </div>

            {/* 4 Playable Tracks listed directly inside */}
            <div className="px-3 flex flex-col gap-1">
              {visibleDaily.map((t) => {
                const isCurrent = playback.trackId === t.id;
                return (
                  <button
                    key={t.id}
                    onClick={() => void playTrack(t.id, dailyMixTracks.map((x) => x.id))}
                    className={`w-full flex items-center gap-3 px-3 py-2 rounded-full text-left transition-all cursor-pointer active:scale-[0.985] ${
                      isCurrent
                        ? "bg-[var(--md-sys-color-primary)]/20 text-[var(--md-sys-color-on-surface)] font-semibold"
                        : "hover:bg-[var(--md-sys-color-on-surface)]/6 text-[var(--md-sys-color-on-surface)]"
                    }`}
                  >
                    <Artwork artHash={t.artHash} className="w-10 h-10 rounded-[12px]" />
                    <div className="min-w-0 flex-1">
                      <div className="text-[13.5px] font-semibold truncate leading-tight">{t.title}</div>
                      <div className="text-[11.5px] text-[var(--md-sys-color-on-surface-variant)] truncate leading-tight mt-0.5">
                        {t.artist}
                      </div>
                    </div>
                    <span className="text-[11px] tabular-nums opacity-60 shrink-0 pr-1">
                      {formatTime(t.durationMs)}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Full-width rounded CTA anchored inside bottom of card */}
            <div className="p-3 pt-2.5">
              <button
                onClick={() => setDailyExpanded((v) => !v)}
                className="w-full h-11 rounded-full bg-[var(--md-sys-color-surface-container-highest)]/70 hover:bg-[var(--md-sys-color-primary)] hover:text-[var(--md-sys-color-on-primary)] text-[13px] font-semibold text-[var(--md-sys-color-on-surface)] flex items-center justify-center gap-2 transition-all active:scale-[0.985] cursor-pointer"
              >
                <span>{dailyExpanded ? "Show fewer tracks" : "Check all of Daily Mix"}</span>
                <Icon name="rounded_arrow_forward" className={`w-4 h-4 transition-transform ${dailyExpanded ? "-rotate-90" : ""}`} />
              </button>
            </div>
          </section>
        )}

        {/* 3. Compact Recently Played Rounded Pills */}
        {showSection("recently_played") && recentlyPlayedTracks.length > 0 && (
          <section className="mb-7">
            <div className="flex items-center justify-between mb-3 px-1">
              <h2 className="text-[17px] font-bold text-[var(--md-sys-color-on-surface)]">
                Recently Played
              </h2>
              <button
                onClick={() => setRoute("stats")}
                className="text-[12px] font-semibold text-[var(--md-sys-color-primary)] hover:underline cursor-pointer inline-flex items-center gap-1"
              >
                See all
                <Icon name="rounded_arrow_forward" className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
              {recentlyPlayedTracks.slice(0, 8).map((t) => {
                const isCurrent = playback.trackId === t.id;
                return (
                  <button
                    key={t.id}
                    onClick={() => void playTrack(t.id, tracks.map((x) => x.id))}
                    className={`flex items-center gap-2.5 pl-1.5 pr-3.5 py-1.5 rounded-full text-left transition-all cursor-pointer active:scale-[0.96] m3-surface-transition ${
                      isCurrent
                        ? "bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]"
                        : "bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface)]"
                    }`}
                  >
                    <Artwork artHash={t.artHash} className="w-9 h-9 rounded-full shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="text-[12.5px] font-semibold truncate leading-tight">{t.title}</div>
                      <div className="text-[10.5px] opacity-70 truncate leading-tight">{t.artist}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* 4. Embedded Listening stats ("Year to date") Card */}
        <section className="mb-7">
          <button
            onClick={() => setRoute("stats")}
            className="w-full rounded-[28px] p-5 bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-surface-container-high)] transition-all cursor-pointer text-left flex items-center justify-between gap-4 active:scale-[0.99] m3-surface-transition"
          >
            <div className="min-w-0 flex-1">
              <div className="text-[11.5px] font-semibold uppercase tracking-wider text-[var(--md-sys-color-primary)] mb-1">
                Listening stats · Year to date
              </div>
              <div className="font-display-expressive text-[32px] leading-tight text-[var(--md-sys-color-on-surface)] mb-2.5">
                {hrs > 0 ? `${hrs} h ${mins} m` : `${mins} m`}
              </div>
              <div className="flex flex-wrap gap-2">
                <span className="px-3 py-1 rounded-full text-[11.5px] font-medium bg-[var(--md-sys-color-surface-container-highest)] text-[var(--md-sys-color-on-surface)]">
                  {stats?.totalPlays ?? 0} total plays
                </span>
                <span className="px-3 py-1 rounded-full text-[11.5px] font-medium bg-[var(--md-sys-color-surface-container-highest)] text-[var(--md-sys-color-on-surface)]">
                  {avgPerDay} avg / day
                </span>
                {stats?.topTracks?.[0] && (
                  <span className="px-3 py-1 rounded-full text-[11.5px] font-medium bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] truncate max-w-[240px]">
                    Top: {stats.topTracks[0].name}
                  </span>
                )}
              </div>
            </div>
            <span className="w-11 h-11 rounded-full bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] flex items-center justify-center shrink-0">
              <Icon name="rounded_arrow_forward" className="w-5 h-5" />
            </span>
          </button>
        </section>

        {/* Optional Audio Bookmarks strip when enabled and non-empty */}
        {showSection("bookmarks") && bookmarks.length > 0 && (
          <section className="mb-4">
            <h2 className="text-[15px] font-bold text-[var(--md-sys-color-on-surface)] mb-2.5 px-1">
              Bookmarks
            </h2>
            <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
              {bookmarks.slice(0, 8).map((bm) => {
                const t = trackMap.get(bm.songId);
                if (!t) return null;
                return (
                  <div
                    key={bm.id}
                    className="flex items-center gap-2.5 pl-1.5 pr-2.5 py-1.5 rounded-full bg-[var(--md-sys-color-surface-container)] shrink-0 max-w-[250px]"
                  >
                    <Artwork artHash={t.artHash} className="w-8 h-8 rounded-full" />
                    <button
                      onClick={async () => {
                        await playTrack(t.id);
                        setTimeout(() => void seek(bm.positionMs), 180);
                      }}
                      className="min-w-0 text-left cursor-pointer"
                    >
                      <div className="text-[12px] font-semibold truncate">{bm.label || t.title}</div>
                      <div className="text-[10px] text-[var(--md-sys-color-primary)] tabular-nums">
                        {formatTime(bm.positionMs)}
                      </div>
                    </button>
                    <button
                      onClick={() => void deleteBookmark(bm.id)}
                      className="w-5 h-5 rounded-full flex items-center justify-center opacity-45 hover:opacity-100 cursor-pointer shrink-0"
                    >
                      <Icon name="rounded_close" className="w-3 h-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </div>
  );
};
