import React, { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";

interface WaveformSeekbarProps {
  trackId: number | null;
  positionMs: number;
  durationMs: number;
  seekEpoch: number;
  onSeekCommit: (positionMs: number) => void;
  onPreviewMs?: (ms: number | null) => void;
}

const BAR_W = 3;
const BAR_GAP = 2;
const PLAYHEAD_W = 2.5;
const peaksCache = new Map<number, number[]>();

/**
 * Direct Canvas 2D port of PixelPlayer's `WaveformSeekbar.kt`:
 * - Rounded vertical amplitude bars decoded in Rust via `symphonia`
 * - Played bars in `--md-sys-color-primary`, unplayed in translucent surface ink
 * - Cursor-locked 60fps drag scrubbing with `seekEpoch` lockout
 */
export const WaveformSeekbar: React.FC<WaveformSeekbarProps> = ({
  trackId,
  positionMs,
  durationMs,
  seekEpoch,
  onSeekCommit,
  onPreviewMs,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [peaks, setPeaks] = useState<number[]>(() => (trackId != null ? peaksCache.get(trackId) ?? [] : []));
  const isDraggingRef = useRef(false);
  const dragFracRef = useRef<number | null>(null);
  const pendingRef = useRef<{ frac: number; epochBefore: number; startedAt: number } | null>(null);
  const [hovered, setHovered] = useState(false);

  useEffect(() => {
    if (trackId == null) {
      setPeaks([]);
      return;
    }
    const cached = peaksCache.get(trackId);
    if (cached) {
      setPeaks(cached);
      return;
    }
    let alive = true;
    setPeaks([]);
    void invoke<number[]>("get_track_waveform", { trackId })
      .then((res) => {
        if (res.length > 0) {
          peaksCache.set(trackId, res);
          if (alive) setPeaks(res);
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [trackId]);

  useEffect(() => {
    const p = pendingRef.current;
    if (!p) return;
    if (seekEpoch > p.epochBefore || Date.now() - p.startedAt > 1800) {
      pendingRef.current = null;
    }
  }, [seekEpoch, positionMs]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (w <= 0 || h <= 0) return;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const styles = getComputedStyle(canvas);
    const primary = styles.getPropertyValue("--md-sys-color-primary").trim() || "#C8BFFF";
    const onSurface = styles.getPropertyValue("--md-sys-color-on-surface").trim() || "#E5E1E9";

    const backendFrac =
      Number.isFinite(durationMs) && durationMs > 0 && Number.isFinite(positionMs)
        ? Math.max(0, Math.min(1, positionMs / durationMs))
        : 0;
    const frac = isDraggingRef.current
      ? (dragFracRef.current ?? backendFrac)
      : pendingRef.current
        ? pendingRef.current.frac
        : backendFrac;

    const count = Math.max(1, Math.floor((w + BAR_GAP) / (BAR_W + BAR_GAP)));
    const pitch = count > 1 ? (w - BAR_W) / (count - 1) : 0;
    const cy = h / 2;
    const playedX = frac * w;

    for (let i = 0; i < count; i++) {
      const x = i * pitch;
      const lvl =
        peaks.length > 0
          ? peaks[Math.min(peaks.length - 1, Math.floor((i / count) * peaks.length))]
          : 0.25 + 0.1 * Math.sin(i * 0.45);
      const bh = Math.max(BAR_W, lvl * (h - 4));
      ctx.fillStyle = x + BAR_W / 2 <= playedX ? primary : onSurface;
      ctx.globalAlpha = x + BAR_W / 2 <= playedX ? 1 : 0.22;
      ctx.beginPath();
      ctx.roundRect(x, cy - bh / 2, BAR_W, bh, BAR_W / 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    if (hovered || isDraggingRef.current) {
      ctx.fillStyle = primary;
      ctx.beginPath();
      ctx.roundRect(playedX - PLAYHEAD_W / 2, 0, PLAYHEAD_W, h, PLAYHEAD_W / 2);
      ctx.fill();
    }
  }, [peaks, positionMs, durationMs, hovered]);

  const fracFromEvent = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = wrapRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 1) return 0;
    return Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
  };

  return (
    <div
      ref={wrapRef}
      onPointerDown={(e) => {
        if (durationMs <= 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        isDraggingRef.current = true;
        const f = fracFromEvent(e);
        dragFracRef.current = f;
        onPreviewMs?.(Math.round(f * durationMs));
      }}
      onPointerMove={(e) => {
        if (!isDraggingRef.current) return;
        const f = fracFromEvent(e);
        dragFracRef.current = f;
        onPreviewMs?.(Math.round(f * durationMs));
      }}
      onPointerUp={(e) => {
        if (!isDraggingRef.current) return;
        try { e.currentTarget.releasePointerCapture(e.pointerId); } catch {}
        const f = fracFromEvent(e);
        isDraggingRef.current = false;
        dragFracRef.current = null;
        pendingRef.current = { frac: f, epochBefore: seekEpoch, startedAt: Date.now() };
        onPreviewMs?.(null);
        if (Number.isFinite(durationMs) && durationMs > 0 && Number.isFinite(f)) {
          onSeekCommit(Math.round(f * durationMs));
        }
      }}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      role="slider"
      aria-label="Waveform playback position"
      className="w-full h-9 flex items-center cursor-pointer select-none touch-none"
    >
      <canvas ref={canvasRef} className="w-full h-8 block" />
    </div>
  );
};
