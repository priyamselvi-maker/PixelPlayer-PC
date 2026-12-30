import React, { useEffect, useRef, useState } from "react";

interface WavySeekbarProps {
  trackId: number | null;
  positionMs: number;
  durationMs: number;
  seekEpoch: number;
  isPlaying: boolean;
  onSeekCommit: (positionMs: number) => void;
  onPreviewMs?: (ms: number | null) => void;
}

const STROKE_W = 5;
const WAVELENGTH = 34; // Matches PixelPlayer WavySliderExpressive feel on desktop
const WAVE_AMP_MAX = 4.2;
const WAVE_PERIOD_MS = 1900;
const EDGE_PAD = 9;
const IDLE_GAP = 6;
const STOP_DOT_R = 2.2;

/**
 * Direct Canvas 2D port of PixelPlayer's `WavySliderExpressive` + `WavyProgressTrack` + `SeekbarScrub`:
 * - Continuous scrolling sine wave on the played segment while playing
 * - Smoothly flattens (`amplitude -> 0`) when paused or dragging
 * - Clean straight unplayed track with dynamic gap around thumb + shrinking end dot
 * - Expressive pill <-> vertical bar thumb morph during pointer interaction
 * - Stops `requestAnimationFrame` completely when paused and flattened (0% idle CPU)
 */
export const WavySeekbar: React.FC<WavySeekbarProps> = ({
  trackId,
  positionMs,
  durationMs,
  seekEpoch,
  isPlaying,
  onSeekCommit,
  onPreviewMs,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  // SeekbarScrub lockout state (refs so 60fps pointer drags never cause unnecessary re-renders)
  const isDraggingRef = useRef(false);
  const dragFracRef = useRef<number | null>(null);
  const pendingRef = useRef<{ frac: number; epochBefore: number; startedAt: number } | null>(null);
  const [hovered, setHovered] = useState(false);

  // Animation refs
  const ampRef = useRef(isPlaying ? 1 : 0);
  const thumbMorphRef = useRef(0); // 0 = circle/pill (16x16), 1 = vertical bar (6x24)
  const phaseRef = useRef(0);
  const displayedFracRef = useRef(durationMs > 0 ? Math.min(1, positionMs / durationMs) : 0);
  const lastFrameRef = useRef(0);
  const rafRef = useRef<number | null>(null);

  // Mirror latest props into refs for the animation loop
  const propsRef = useRef({ positionMs, durationMs, seekEpoch, isPlaying, hovered });
  propsRef.current = { positionMs, durationMs, seekEpoch, isPlaying, hovered };

  // Reset scrub state immediately whenever the song changes
  useEffect(() => {
    isDraggingRef.current = false;
    dragFracRef.current = null;
    pendingRef.current = null;
    displayedFracRef.current = 0;
  }, [trackId]);

  // Resolve pending seek once Rust confirms a newer seekEpoch (or 1.8s timeout fallback)
  useEffect(() => {
    const p = pendingRef.current;
    if (!p) return;
    if (seekEpoch > p.epochBefore || Date.now() - p.startedAt > 1800) {
      pendingRef.current = null;
    }
  }, [seekEpoch, positionMs]);

  const drawFrame = (now: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dt = lastFrameRef.current > 0 ? Math.min(50, now - lastFrameRef.current) : 16;
    lastFrameRef.current = now;

    const { positionMs: pos, durationMs: dur, isPlaying: playing, hovered: isHov } = propsRef.current;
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

    // Resolve CSS theme colors
    const styles = getComputedStyle(canvas);
    const primary = styles.getPropertyValue("--md-sys-color-primary").trim() || "#C8BFFF";
    const onSurface = styles.getPropertyValue("--md-sys-color-on-surface").trim() || "#E5E1E9";

    const dragging = isDraggingRef.current;
    const pending = pendingRef.current;
    const backendFrac =
      Number.isFinite(dur) && dur > 0 && Number.isFinite(pos)
        ? Math.max(0, Math.min(1, pos / dur))
        : 0;
    const targetFrac = dragging
      ? (dragFracRef.current ?? backendFrac)
      : pending
        ? pending.frac
        : backendFrac;

    // Smooth visual catch-up between 80ms backend ticks; instant while dragging or large jump
    if (dragging || Math.abs(displayedFracRef.current - targetFrac) > 0.08) {
      displayedFracRef.current = targetFrac;
    } else {
      const k = Math.min(1, dt / 90);
      displayedFracRef.current += (targetFrac - displayedFracRef.current) * k;
    }

    const frac = Math.max(0, Math.min(1, displayedFracRef.current));
    const shouldWave = playing && !dragging && frac > 0.002;
    const targetAmp = shouldWave ? 1 : 0;
    const ampRate = dt / 480; // ~480ms smooth grow / flatten
    if (ampRef.current < targetAmp) ampRef.current = Math.min(1, ampRef.current + ampRate);
    else if (ampRef.current > targetAmp) ampRef.current = Math.max(0, ampRef.current - ampRate);

    const targetMorph = dragging || isHov ? 1 : 0;
    const morphRate = dt / 200;
    if (thumbMorphRef.current < targetMorph) thumbMorphRef.current = Math.min(1, thumbMorphRef.current + morphRate);
    else if (thumbMorphRef.current > targetMorph) thumbMorphRef.current = Math.max(0, thumbMorphRef.current - morphRate);

    if (ampRef.current > 0.001) {
      phaseRef.current = (phaseRef.current + (dt / WAVE_PERIOD_MS) * Math.PI * 2) % (Math.PI * 2);
    }

    const cy = h / 2;
    const trackStart = EDGE_PAD;
    const trackEnd = Math.max(trackStart + 1, w - EDGE_PAD);
    const trackW = trackEnd - trackStart;
    const thumbX = trackStart + trackW * frac;
    const morph = thumbMorphRef.current;
    const gap = IDLE_GAP + morph * 2.5 + ampRef.current * 1.2;

    // 1. Unplayed straight track
    const rightStart = Math.min(trackEnd, thumbX + gap + STROKE_W * 0.6);
    if (trackEnd > rightStart) {
      ctx.beginPath();
      ctx.moveTo(rightStart, cy);
      ctx.lineTo(trackEnd, cy);
      ctx.strokeStyle = onSurface;
      ctx.globalAlpha = 0.2;
      ctx.lineWidth = STROKE_W;
      ctx.lineCap = "round";
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // 2. End-of-track stop dot (shrinks smoothly as progress reaches 100%)
    const distFromEnd = trackEnd - thumbX;
    const dotScale = Math.max(0, Math.min(1, (distFromEnd - 8) / 14));
    if (dotScale > 0.05) {
      ctx.beginPath();
      ctx.arc(trackEnd, cy, STOP_DOT_R * dotScale, 0, Math.PI * 2);
      ctx.fillStyle = primary;
      ctx.fill();
    }

    // 3. Played track segment — wavy sine while playing, smooth flat line when paused/dragging
    const leftEnd = Math.max(trackStart, thumbX - gap - STROKE_W * 0.6);
    if (leftEnd > trackStart + 1) {
      const ampPx = WAVE_AMP_MAX * ampRef.current;
      ctx.beginPath();
      if (ampPx <= 0.05) {
        ctx.moveTo(trackStart, cy);
        ctx.lineTo(leftEnd, cy);
      } else {
        const step = 3;
        for (let x = trackStart; x <= leftEnd; x += step) {
          const theta = ((x - trackStart) / WAVELENGTH) * Math.PI * 2 - phaseRef.current;
          const y = cy + Math.sin(theta) * ampPx;
          if (x === trackStart) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        const thetaEnd = ((leftEnd - trackStart) / WAVELENGTH) * Math.PI * 2 - phaseRef.current;
        ctx.lineTo(leftEnd, cy + Math.sin(thetaEnd) * ampPx);
      }
      ctx.strokeStyle = primary;
      ctx.lineWidth = STROKE_W;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.stroke();
    }

    // 4. Expressive morphing thumb (pill/circle 15x15 -> vertical bar 6x24 on hover/drag)
    const thumbW = 15 + (6 - 15) * morph;
    const thumbH = 15 + (24 - 15) * morph;
    const rx = thumbW / 2;
    ctx.beginPath();
    ctx.roundRect(thumbX - thumbW / 2, cy - thumbH / 2, thumbW, thumbH, rx);
    ctx.fillStyle = primary;
    ctx.fill();

    // Keep animating ONLY while playing, waving, dragging, or finishing a smooth settle
    const needsMore =
      playing ||
      dragging ||
      ampRef.current > 0.005 ||
      Math.abs(thumbMorphRef.current - targetMorph) > 0.01 ||
      Math.abs(displayedFracRef.current - targetFrac) > 0.001;

    if (needsMore) {
      rafRef.current = requestAnimationFrame(drawFrame);
    } else {
      rafRef.current = null;
      lastFrameRef.current = 0;
    }
  };

  const kickLoop = () => {
    if (rafRef.current == null) {
      rafRef.current = requestAnimationFrame(drawFrame);
    }
  };

  useEffect(() => {
    kickLoop();
  }, [positionMs, durationMs, isPlaying, hovered, trackId]);

  useEffect(() => {
    const onResize = () => kickLoop();
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    };
  }, []);

  const fracFromEvent = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = wrapRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= EDGE_PAD * 2) return 0;
    const usable = rect.width - EDGE_PAD * 2;
    return Math.max(0, Math.min(1, (e.clientX - rect.left - EDGE_PAD) / usable));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (durationMs <= 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    isDraggingRef.current = true;
    const f = fracFromEvent(e);
    dragFracRef.current = f;
    displayedFracRef.current = f;
    onPreviewMs?.(Math.round(f * durationMs));
    kickLoop();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current) return;
    const f = fracFromEvent(e);
    dragFracRef.current = f;
    displayedFracRef.current = f;
    onPreviewMs?.(Math.round(f * durationMs));
    kickLoop();
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current) return;
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch {}
    const f = fracFromEvent(e);
    isDraggingRef.current = false;
    dragFracRef.current = null;
    displayedFracRef.current = f;
    pendingRef.current = { frac: f, epochBefore: seekEpoch, startedAt: Date.now() };
    onPreviewMs?.(null);
    if (Number.isFinite(durationMs) && durationMs > 0 && Number.isFinite(f)) {
      onSeekCommit(Math.round(f * durationMs));
    }
    kickLoop();
  };

  const handlePointerCancel = () => {
    isDraggingRef.current = false;
    dragFracRef.current = null;
    onPreviewMs?.(null);
    kickLoop();
  };

  return (
    <div
      ref={wrapRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onPointerEnter={() => {
        setHovered(true);
        kickLoop();
      }}
      onPointerLeave={() => {
        setHovered(false);
        kickLoop();
      }}
      role="slider"
      aria-label="Playback position"
      aria-valuemin={0}
      aria-valuemax={Math.max(1, durationMs)}
      aria-valuenow={Math.round(positionMs)}
      className="w-full h-9 flex items-center cursor-pointer select-none touch-none"
    >
      <canvas ref={canvasRef} className="w-full h-8 block" />
    </div>
  );
};
