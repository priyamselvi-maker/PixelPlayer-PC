import React, { useEffect, useRef } from "react";

interface AmbientLyricsBackdropProps {
  active: boolean;
  className?: string;
}

interface Particle {
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  phase: number;
  useTertiary: boolean;
}

/**
 * Lightweight GPU-friendly Canvas 2D ambient particle & luminous focus haze
 * tinted dynamically by the active Material 3 HCT palette.
 */
export const AmbientLyricsBackdrop: React.FC<AmbientLyricsBackdropProps> = ({
  active,
  className = "",
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!active) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const particles: Particle[] = Array.from({ length: 18 }, (_, i) => ({
      x: (i * 0.6180339) % 1,
      y: ((i * 0.381966) + 0.13) % 1,
      r: 36 + (i % 5) * 26,
      vx: (i % 2 === 0 ? 1 : -1) * (0.004 + (i % 4) * 0.0018),
      vy: (i % 3 === 0 ? -1 : 1) * (0.003 + (i % 5) * 0.0012),
      phase: i * 1.17,
      useTertiary: i % 3 === 0,
    }));

    let raf = 0;
    let last = performance.now();

    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (w > 0 && h > 0) {
        if (canvas.width !== Math.round(w * 0.5) || canvas.height !== Math.round(h * 0.5)) {
          // Half-resolution offscreen canvas keeps GPU/CPU feather-light (matches HalfResolutionBlur.kt!)
          canvas.width = Math.max(1, Math.round(w * 0.5));
          canvas.height = Math.max(1, Math.round(h * 0.5));
        }
        const cw = canvas.width;
        const ch = canvas.height;
        const styles = getComputedStyle(canvas);
        const primary = styles.getPropertyValue("--md-sys-color-primary").trim() || "#C8BFFF";
        const tertiary = styles.getPropertyValue("--md-sys-color-tertiary").trim() || "#ECB8CD";

        ctx.clearRect(0, 0, cw, ch);
        for (const p of particles) {
          p.x = (p.x + p.vx * dt + 1) % 1;
          p.y = (p.y + p.vy * dt + 1) % 1;
          p.phase += dt * 0.7;
          const pulse = 0.06 + 0.045 * Math.sin(p.phase);
          const cx = p.x * cw;
          const cy = p.y * ch;
          const rr = p.r * 0.65;
          const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, rr);
          grad.addColorStop(0, p.useTertiary ? tertiary : primary);
          grad.addColorStop(1, "transparent");
          ctx.globalAlpha = pulse;
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(cx, cy, rr, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }
      raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [active]);

  if (!active) return null;

  return (
    <canvas
      ref={canvasRef}
      className={`pointer-events-none select-none ${className}`}
      style={{ filter: "blur(18px)" }}
    />
  );
};
