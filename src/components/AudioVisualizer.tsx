import React, { useEffect, useRef } from "react";
import { listen } from "@tauri-apps/api/event";
import { usePlayerStore } from "../store/usePlayerStore";

interface AudioVisualizerProps {
  className?: string;
}

/** Lightweight Canvas 2D M3 Expressive visualizer (Bars / Wave) tinted by active HCT colors. */
export const AudioVisualizer: React.FC<AudioVisualizerProps> = ({ className = "w-full h-14" }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const bandsRef = useRef<number[]>(new Array(32).fill(0));
  const { visualizerEnabled, visualizerStyle, playback } = usePlayerStore();

  useEffect(() => {
    if (!visualizerEnabled) return;
    const unlistenPromise = listen<number[]>("visualizer-frame", (event) => {
      bandsRef.current = event.payload;
    });
    return () => {
      void unlistenPromise.then((u) => u());
    };
  }, [visualizerEnabled]);

  useEffect(() => {
    if (!visualizerEnabled) return;
    let rafId = 0;

    const render = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = canvas.clientWidth;
        const h = canvas.clientHeight;
        if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
          canvas.width = Math.max(1, Math.floor(w * dpr));
          canvas.height = Math.max(1, Math.floor(h * dpr));
        }
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, w, h);

          const styles = getComputedStyle(document.documentElement);
          const primary = styles.getPropertyValue("--md-sys-color-primary").trim() || "#C8BFFF";
          const tertiary = styles.getPropertyValue("--md-sys-color-tertiary").trim() || "#ECB8CD";

          const bands = bandsRef.current;
          // Decay gracefully when paused
          if (!playback.isPlaying) {
            for (let i = 0; i < bands.length; i++) {
              bands[i] *= 0.88;
            }
          }

          if (visualizerStyle === "bars") {
            const count = bands.length;
            const gap = 3;
            const barW = Math.max(2, (w - gap * (count - 1)) / count);
            const grad = ctx.createLinearGradient(0, h, 0, 0);
            grad.addColorStop(0, primary);
            grad.addColorStop(1, tertiary);
            ctx.fillStyle = grad;

            for (let i = 0; i < count; i++) {
              const v = Math.max(0.06, Math.min(1, bands[i] ?? 0));
              const bh = v * (h - 4);
              const x = i * (barW + gap);
              const y = h - bh;
              const r = Math.min(barW / 2, bh / 2, 6);
              ctx.beginPath();
              ctx.roundRect(x, y, barW, bh, r);
              ctx.fill();
            }
          } else {
            // Smooth expressive spline wave
            const count = bands.length;
            const grad = ctx.createLinearGradient(0, 0, w, 0);
            grad.addColorStop(0, primary);
            grad.addColorStop(0.5, tertiary);
            grad.addColorStop(1, primary);

            ctx.beginPath();
            const mid = h * 0.52;
            const amp = h * 0.44;
            for (let i = 0; i < count; i++) {
              const x = (i / (count - 1)) * w;
              const sign = i % 2 === 0 ? -1 : 1;
              const y = mid + sign * (bands[i] ?? 0) * amp;
              if (i === 0) {
                ctx.moveTo(x, y);
              } else {
                const prevX = ((i - 1) / (count - 1)) * w;
                const prevSign = (i - 1) % 2 === 0 ? -1 : 1;
                const prevY = mid + prevSign * (bands[i - 1] ?? 0) * amp;
                const cx = (prevX + x) * 0.5;
                ctx.bezierCurveTo(cx, prevY, cx, y, x, y);
              }
            }
            ctx.strokeStyle = grad;
            ctx.lineWidth = 3;
            ctx.lineCap = "round";
            ctx.stroke();
          }
        }
      }
      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [visualizerEnabled, visualizerStyle, playback.isPlaying]);

  if (!visualizerEnabled) return null;

  return <canvas ref={canvasRef} className={`block ${className}`} />;
};
