import React, { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { AnimatePresence, motion } from "framer-motion";
import { usePlayerStore } from "../store/usePlayerStore";
import { artworkUrl, formatTime } from "../lib/utils";
import { Artwork } from "./Artwork";
import { Icon } from "./Icon";
import { M3EConnectedGroup } from "./m3e/M3EConnectedGroup";
import { M3ESegmentedGroup } from "./m3e/M3ESegmentedGroup";
import { ProfileAvatar } from "./m3e/ProfileAvatar";

interface RankedItem {
  id: number | null;
  name: string;
  subtitle: string;
  artHash: string | null;
  plays: number;
  totalMs: number;
}

interface ListeningStats {
  totalPlays: number;
  totalMinutes: number;
  uniqueTracks: number;
  uniqueArtists: number;
  streakDays: number;
  rangeLabel: string;
  topTracks: RankedItem[];
  topArtists: RankedItem[];
  topAlbums: RankedItem[];
}

type RangeKey = "7d" | "30d" | "90d" | "365d" | "all";
type CardKind = "song" | "lyric" | "receipt";

export const StatsRecapView: React.FC = () => {
  const { tracks, playback, lyrics, prefs, playTrack, loadPlaylists, showToast } = usePlayerStore();
  const [range, setRange] = useState<RangeKey>("30d");
  const [stats, setStats] = useState<ListeningStats | null>(null);
  const [subTab, setSubTab] = useState<"stats" | "recap" | "share">("stats");
  const [recapSlide, setRecapSlide] = useState(0);
  const [cardKind, setCardKind] = useState<CardKind>("song");
  const [customLyric, setCustomLyric] = useState("");
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const activeTrack = tracks.find((t) => t.id === playback.trackId) ?? tracks[0] ?? null;

  useEffect(() => {
    void invoke<ListeningStats>("get_listening_stats", { range })
      .then(setStats)
      .catch(() => setStats(null));
  }, [range]);

  useEffect(() => {
    if (!customLyric && lyrics?.lines?.length) {
      setCustomLyric(lyrics.lines.slice(0, 2).map((l) => l.text).join("\n"));
    }
  }, [lyrics, customLyric]);

  // Draw crisp 1080x1350 Share Card on Canvas 2D
  useEffect(() => {
    if (subTab !== "share" || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const W = 540;
    const H = 675;
    canvas.width = W;
    canvas.height = H;

    const cs = getComputedStyle(document.documentElement);
    const primary = cs.getPropertyValue("--md-sys-color-primary").trim() || "#A0CF9D";
    const bg = cs.getPropertyValue("--md-sys-color-background").trim() || "#101410";
    const card = cs.getPropertyValue("--md-sys-color-surface-container-high").trim() || "#232923";
    const fg = cs.getPropertyValue("--md-sys-color-on-surface").trim() || "#E4ECE3";
    const muted = cs.getPropertyValue("--md-sys-color-on-surface-variant").trim() || "#A4B3A4";

    const drawCard = (coverImg: HTMLImageElement | null) => {
      // Backdrop gradient
      const grad = ctx.createLinearGradient(0, 0, W, H);
      grad.addColorStop(0, bg);
      grad.addColorStop(1, card);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);

      // Soft accent glow
      const rad = ctx.createRadialGradient(W * 0.5, H * 0.28, 30, W * 0.5, H * 0.28, 340);
      rad.addColorStop(0, `${primary}44`);
      rad.addColorStop(1, "transparent");
      ctx.fillStyle = rad;
      ctx.fillRect(0, 0, W, H);

      // Header branding
      ctx.fillStyle = primary;
      ctx.font = '700 18px "Google Sans Flex", system-ui, sans-serif';
      ctx.fillText("PixelPlayer", 38, 48);
      ctx.fillStyle = muted;
      ctx.font = '500 13px "Google Sans Flex", system-ui, sans-serif';
      ctx.textAlign = "right";
      ctx.fillText(prefs.localProfile.displayName || "Listener", W - 38, 48);
      ctx.textAlign = "left";

      if (cardKind === "receipt") {
        // Listening Receipt Card
        ctx.fillStyle = "#FAF8F2";
        ctx.beginPath();
        ctx.roundRect(42, 78, W - 84, H - 122, 22);
        ctx.fill();

        ctx.fillStyle = "#181818";
        ctx.textAlign = "center";
        ctx.font = '800 22px "Google Sans Flex", system-ui, sans-serif';
        ctx.fillText("LISTENING RECEIPT", W / 2, 126);
        ctx.font = '500 12px monospace';
        ctx.fillStyle = "#555";
        ctx.fillText(`${(stats?.rangeLabel || "LAST 30 DAYS").toUpperCase()} · ${prefs.localProfile.displayName.toUpperCase()}`, W / 2, 150);

        ctx.strokeStyle = "#BDBDBD";
        ctx.setLineDash([5, 5]);
        ctx.beginPath();
        ctx.moveTo(72, 170);
        ctx.lineTo(W - 72, 170);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.textAlign = "left";
        const rows = (stats?.topTracks ?? []).slice(0, 8);
        let y = 205;
        rows.forEach((tr, idx) => {
          ctx.fillStyle = "#181818";
          ctx.font = '600 13px "Google Sans Flex", monospace';
          const label = `${String(idx + 1).padStart(2, "0")}  ${tr.name.slice(0, 26)}`;
          ctx.fillText(label, 72, y);
          ctx.textAlign = "right";
          ctx.fillText(`${tr.plays}x`, W - 72, y);
          ctx.textAlign = "left";
          ctx.fillStyle = "#666";
          ctx.font = '400 11px monospace';
          ctx.fillText(`    ${tr.subtitle.slice(0, 30)}`, 72, y + 16);
          y += 42;
        });

        ctx.strokeStyle = "#BDBDBD";
        ctx.setLineDash([5, 5]);
        ctx.beginPath();
        ctx.moveTo(72, H - 118);
        ctx.lineTo(W - 72, H - 118);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = "#181818";
        ctx.font = '700 14px monospace';
        ctx.fillText(`TOTAL PLAYS`, 72, H - 88);
        ctx.textAlign = "right";
        ctx.fillText(`${stats?.totalPlays ?? 0} (${stats?.totalMinutes ?? 0} min)`, W - 72, H - 88);
        ctx.textAlign = "left";
        return;
      }

      if (cardKind === "song" && activeTrack) {
        const size = 320;
        const x0 = (W - size) / 2;
        const y0 = 96;
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(x0, y0, size, size, 32);
        ctx.clip();
        if (coverImg) {
          ctx.drawImage(coverImg, x0, y0, size, size);
        } else {
          ctx.fillStyle = card;
          ctx.fillRect(x0, y0, size, size);
          ctx.fillStyle = primary;
          ctx.font = '700 96px system-ui';
          ctx.textAlign = "center";
          ctx.fillText("♪", W / 2, y0 + size / 2 + 32);
          ctx.textAlign = "left";
        }
        ctx.restore();

        ctx.fillStyle = fg;
        ctx.textAlign = "center";
        ctx.font = '800 28px "Google Sans Flex", system-ui, sans-serif';
        ctx.fillText(activeTrack.title.slice(0, 26), W / 2, 476);
        ctx.fillStyle = muted;
        ctx.font = '500 18px "Google Sans Flex", system-ui, sans-serif';
        ctx.fillText(activeTrack.artist.slice(0, 32), W / 2, 510);
        ctx.fillStyle = primary;
        ctx.font = '600 13px "Google Sans Flex", system-ui, sans-serif';
        ctx.fillText(`${activeTrack.album.slice(0, 34)} · ${formatTime(activeTrack.durationMs)}`, W / 2, 548);
        ctx.textAlign = "left";
        return;
      }

      // Lyric Card
      ctx.fillStyle = fg;
      ctx.font = '800 32px "Google Sans Flex", "Noto Sans Tamil", system-ui, sans-serif';
      const rawLines = (customLyric || "Music is what feelings sound like.").split("\n").slice(0, 7);
      let ly = 210;
      rawLines.forEach((line) => {
        ctx.fillText(line.slice(0, 28), 46, ly);
        ly += 48;
      });
      if (activeTrack) {
        ctx.fillStyle = primary;
        ctx.font = '700 18px "Google Sans Flex", system-ui, sans-serif';
        ctx.fillText(activeTrack.title.slice(0, 30), 46, H - 96);
        ctx.fillStyle = muted;
        ctx.font = '500 14px "Google Sans Flex", system-ui, sans-serif';
        ctx.fillText(activeTrack.artist.slice(0, 34), 46, H - 68);
      }
    };

    const src = artworkUrl(activeTrack?.artHash ?? null);
    if (src && cardKind === "song") {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => drawCard(img);
      img.onerror = () => drawCard(null);
      img.src = src;
    } else {
      drawCard(null);
    }
  }, [subTab, cardKind, activeTrack, stats, customLyric, prefs.localProfile.displayName]);

  const handleSavePng = () => {
    if (!canvasRef.current) return;
    const url = canvasRef.current.toDataURL("image/png");
    const a = document.createElement("a");
    a.href = url;
    a.download = `pixelplayer-${cardKind}-card.png`;
    a.click();
    showToast(`Exported ${cardKind} card PNG`);
  };

  const handleCreateRecapMix = async () => {
    try {
      const name = `Recap Mix · ${stats?.rangeLabel ?? "Top Tracks"}`;
      await invoke("create_recap_mix", { name, range });
      await loadPlaylists();
      showToast(`Created playlist “${name}”`);
    } catch (e) {
      showToast(String(e));
    }
  };

  const slides = [
    {
      eyebrow: `${stats?.rangeLabel ?? "Your"} Listening`,
      big: `${stats?.totalMinutes ?? 0} min`,
      sub: `${stats?.totalPlays ?? 0} plays across ${stats?.uniqueTracks ?? 0} songs`,
    },
    {
      eyebrow: "Top Artist",
      big: stats?.topArtists[0]?.name ?? "Play more music!",
      sub: stats?.topArtists[0] ? `${stats.topArtists[0].plays} plays` : "Start listening to unlock your recap",
    },
    {
      eyebrow: "On Repeat",
      big: stats?.topTracks[0]?.name ?? "No tracks yet",
      sub: stats?.topTracks[0] ? `${stats.topTracks[0].subtitle} · ${stats.topTracks[0].plays} plays` : "",
    },
    {
      eyebrow: "Listening Streak",
      big: `${stats?.streakDays ?? 0} days`,
      sub: `${stats?.uniqueArtists ?? 0} unique artists discovered`,
    },
  ];

  return (
    <div className="h-full overflow-y-auto px-7 pt-6 pb-32">
      <div className="max-w-5xl">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
          <div className="flex items-center gap-3.5">
            <ProfileAvatar size={46} />
            <div>
              <h1 className="font-display-expressive text-[34px] leading-tight text-[var(--md-sys-color-on-surface)]">
                Stats &amp; Recaps
              </h1>
              <p className="text-[12px] text-[var(--md-sys-color-on-surface-variant)]">
                {prefs.localProfile.displayName} · Local SQLite Listening History
              </p>
            </div>
          </div>

          <M3EConnectedGroup
            value={subTab}
            onChange={(v) => setSubTab(v as "stats" | "recap" | "share")}
            options={[
              { id: "stats", label: "Stats" },
              { id: "recap", label: "Recap Story" },
              { id: "share", label: "Share Cards" },
            ]}
          />
        </div>

        {/* Time range filter */}
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <M3EConnectedGroup
            value={range}
            onChange={(v) => setRange(v as RangeKey)}
            options={[
              { id: "7d", label: "7D" },
              { id: "30d", label: "30D" },
              { id: "90d", label: "90D" },
              { id: "365d", label: "Year" },
              { id: "all", label: "All Time" },
            ]}
          />
          <button
            onClick={() => void handleCreateRecapMix()}
            className="h-9 px-4 rounded-full text-[12px] font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] cursor-pointer active:scale-95 transition-transform"
          >
            + Save Recap Mix Playlist
          </button>
        </div>

        {subTab === "stats" && (
          <div className="space-y-5">
            {/* KPI Grid */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {[
                { label: "Total Plays", value: String(stats?.totalPlays ?? 0) },
                { label: "Listening Time", value: `${stats?.totalMinutes ?? 0} min` },
                { label: "Unique Tracks", value: String(stats?.uniqueTracks ?? 0) },
                { label: "Current Streak", value: `${stats?.streakDays ?? 0} d` },
              ].map((k) => (
                <div key={k.label} className="rounded-[24px] p-4 bg-[var(--md-sys-color-surface-container)] m3-surface-transition">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--md-sys-color-on-surface-variant)]">
                    {k.label}
                  </div>
                  <div className="font-display-expressive text-[28px] text-[var(--md-sys-color-primary)] mt-1">
                    {k.value}
                  </div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <M3ESegmentedGroup title="Top Tracks">
                {(stats?.topTracks ?? []).length === 0 ? (
                  <div className="text-[13px] opacity-65 py-4 text-center">Play a few songs to populate your stats!</div>
                ) : (
                  (stats?.topTracks ?? []).slice(0, 6).map((tr, i) => (
                    <button
                      key={`${tr.id}-${i}`}
                      onClick={() => tr.id != null && void playTrack(tr.id)}
                      className="w-full flex items-center gap-3 text-left cursor-pointer hover:opacity-90"
                    >
                      <span className="w-5 text-[12px] font-bold text-[var(--md-sys-color-primary)]">{i + 1}</span>
                      <Artwork artHash={tr.artHash} className="w-10 h-10 rounded-xl" />
                      <div className="min-w-0 flex-1">
                        <div className="text-[13px] font-semibold truncate">{tr.name}</div>
                        <div className="text-[11px] opacity-70 truncate">{tr.subtitle}</div>
                      </div>
                      <span className="text-[12px] font-semibold tabular-nums opacity-80">{tr.plays} plays</span>
                    </button>
                  ))
                )}
              </M3ESegmentedGroup>

              <M3ESegmentedGroup title="Top Artists">
                {(stats?.topArtists ?? []).length === 0 ? (
                  <div className="text-[13px] opacity-65 py-4 text-center">No artist stats yet.</div>
                ) : (
                  (stats?.topArtists ?? []).slice(0, 6).map((ar, i) => (
                    <div key={`${ar.name}-${i}`} className="flex items-center gap-3">
                      <span className="w-5 text-[12px] font-bold text-[var(--md-sys-color-primary)]">{i + 1}</span>
                      <Artwork artHash={ar.artHash} className="w-10 h-10 rounded-full" />
                      <div className="min-w-0 flex-1">
                        <div className="text-[13px] font-semibold truncate">{ar.name}</div>
                        <div className="text-[11px] opacity-70">{ar.subtitle}</div>
                      </div>
                      <span className="text-[12px] font-semibold tabular-nums opacity-80">{ar.plays} plays</span>
                    </div>
                  ))
                )}
              </M3ESegmentedGroup>
            </div>
          </div>
        )}

        {subTab === "recap" && (
          <div className="max-w-xl mx-auto">
            <AnimatePresence mode="wait">
              <motion.div
                key={recapSlide}
                initial={{ opacity: 0, scale: 0.94, y: 18 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, y: -14 }}
                transition={{ type: "spring", stiffness: 360, damping: 28 }}
                className="rounded-[32px] p-10 min-h-[340px] flex flex-col items-center justify-center text-center bg-gradient-to-br from-[var(--md-sys-color-primary-container)]/75 via-[var(--md-sys-color-surface-container)] to-[var(--md-sys-color-secondary-container)]/65 shadow-xl"
              >
                <div className="text-[12px] font-bold uppercase tracking-widest text-[var(--md-sys-color-primary)] mb-3">
                  {slides[recapSlide].eyebrow}
                </div>
                <div className="font-display-expressive text-[44px] leading-tight text-[var(--md-sys-color-on-surface)] mb-3">
                  {slides[recapSlide].big}
                </div>
                <div className="text-[14px] text-[var(--md-sys-color-on-surface-variant)]">
                  {slides[recapSlide].sub}
                </div>
              </motion.div>
            </AnimatePresence>

            <div className="flex items-center justify-center gap-3 mt-5">
              <button
                onClick={() => setRecapSlide((i) => (i - 1 + slides.length) % slides.length)}
                className="w-10 h-10 rounded-full flex items-center justify-center bg-[var(--md-sys-color-surface-container-high)] cursor-pointer"
                aria-label="Previous slide"
              >
                <Icon name="rounded_arrow_back" className="w-5 h-5" />
              </button>
              <div className="flex gap-1.5">
                {slides.map((_, i) => (
                  <button
                    key={i}
                    onClick={() => setRecapSlide(i)}
                    className={`h-2 rounded-full transition-all cursor-pointer ${
                      i === recapSlide ? "w-7 bg-[var(--md-sys-color-primary)]" : "w-2 bg-[var(--md-sys-color-outline-variant)]"
                    }`}
                  />
                ))}
              </div>
              <button
                onClick={() => setRecapSlide((i) => (i + 1) % slides.length)}
                className="w-10 h-10 rounded-full flex items-center justify-center bg-[var(--md-sys-color-surface-container-high)] cursor-pointer rotate-180"
                aria-label="Next slide"
              >
                <Icon name="rounded_arrow_back" className="w-5 h-5" />
              </button>
            </div>
          </div>
        )}

        {subTab === "share" && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
            <div className="space-y-4">
              <M3EConnectedGroup
                value={cardKind}
                onChange={(v) => setCardKind(v as CardKind)}
                options={[
                  { id: "song", label: "Song Card" },
                  { id: "lyric", label: "Lyric Card" },
                  { id: "receipt", label: "Receipt Card" },
                ]}
              />

              {cardKind === "lyric" && (
                <div>
                  <label className="block text-[12px] font-semibold mb-1.5">Lyric Lines</label>
                  <textarea
                    value={customLyric}
                    onChange={(e) => setCustomLyric(e.target.value)}
                    rows={5}
                    className="w-full rounded-[20px] p-3.5 text-[13px] bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface)] outline-none resize-none"
                    placeholder="Type or paste favorite lyric lines…"
                  />
                </div>
              )}

              <button
                onClick={handleSavePng}
                className="h-11 px-6 rounded-full text-[13px] font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] inline-flex items-center gap-2 cursor-pointer active:scale-95 transition-transform"
              >
                <Icon name="rounded_download" className="w-4 h-4" />
                Export PNG Card
              </button>
            </div>

            <div className="flex justify-center">
              <canvas
                ref={canvasRef}
                className="w-full max-w-[340px] rounded-[28px] shadow-2xl border border-[var(--md-sys-color-outline-variant)]/25"
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
