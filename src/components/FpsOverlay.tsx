import React, { useEffect, useState } from "react";
import { usePlayerStore } from "../store/usePlayerStore";

export const FpsOverlay: React.FC = () => {
  const showFpsOverlay = usePlayerStore((s) => s.showFpsOverlay);
  const [fps, setFps] = useState(60);
  const [frameMs, setFrameMs] = useState(16.6);

  useEffect(() => {
    if (!showFpsOverlay) return;
    let raf = 0;
    let frames = 0;
    let last = performance.now();
    const tick = (now: number) => {
      frames += 1;
      const elapsed = now - last;
      if (elapsed >= 500) {
        const curFps = (frames * 1000) / elapsed;
        setFps(Math.round(curFps));
        setFrameMs(elapsed / Math.max(1, frames));
        frames = 0;
        last = now;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [showFpsOverlay]);

  if (!showFpsOverlay) return null;

  return (
    <div className="fixed top-11 right-3 z-[90] px-2.5 py-1 rounded-full bg-black/75 text-[#5CF29F] border border-white/10 font-mono text-[10px] tabular-nums pointer-events-none select-none shadow-lg">
      {fps} FPS · {frameMs.toFixed(1)} ms
    </div>
  );
};
