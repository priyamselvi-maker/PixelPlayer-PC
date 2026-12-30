import React from "react";
import { motion } from "framer-motion";
import type { PlayPauseShapeStyle } from "../../lib/types";

function buildCookie9Path(cx: number, cy: number, rBase: number, rAmp: number): string {
  const lobes = 9;
  const steps = 108;
  const pts: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const theta = (i / steps) * Math.PI * 2;
    const r = rBase + Math.cos(theta * lobes) * rAmp;
    const x = cx + Math.cos(theta) * r;
    const y = cy + Math.sin(theta) * r;
    pts.push(`${i === 0 ? "M" : "L"}${x.toFixed(2)},${y.toFixed(2)}`);
  }
  return pts.join(" ") + " Z";
}

const COOKIE_PATH = buildCookie9Path(50, 50, 44.5, 4.2);
const CIRCLE_PATH = buildCookie9Path(50, 50, 46.5, 0);

interface Cookie9PlayButtonProps {
  isPlaying: boolean;
  shapeStyle?: PlayPauseShapeStyle;
  onClick: () => void;
  children: React.ReactNode;
  className?: string;
}

/**
 * PixelPlayer's morphing Play/Pause button supporting all 3 repo styles:
 * - `spinning_cookie`: gently rotating 9-sided cookie while playing ↔ circle when paused
 * - `cookie`: static 9-sided cookie while playing ↔ circle when paused
 * - `rounded_square`: classic M3 rounded squircle while playing ↔ pill/circle when paused
 */
export const Cookie9PlayButton: React.FC<Cookie9PlayButtonProps> = ({
  isPlaying,
  shapeStyle = "spinning_cookie",
  onClick,
  children,
  className = "w-[78px] h-[78px]",
}) => {
  if (shapeStyle === "rounded_square") {
    return (
      <motion.button
        type="button"
        onClick={onClick}
        whileTap={{ scale: 0.92 }}
        animate={{ borderRadius: isPlaying ? "24px" : "999px" }}
        transition={{ type: "spring", stiffness: 460, damping: 26 }}
        aria-label={isPlaying ? "Pause" : "Play"}
        className={`relative flex items-center justify-center cursor-pointer shrink-0 select-none bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] shadow-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]/60 ${className}`}
      >
        {children}
      </motion.button>
    );
  }

  const spins = shapeStyle === "spinning_cookie" && isPlaying;

  return (
    <motion.button
      type="button"
      onClick={onClick}
      whileTap={{ scale: 0.92 }}
      transition={{ type: "spring", stiffness: 520, damping: 28 }}
      aria-label={isPlaying ? "Pause" : "Play"}
      className={`relative flex items-center justify-center cursor-pointer shrink-0 select-none rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]/60 ${className}`}
    >
      <motion.svg
        viewBox="0 0 100 100"
        animate={{ rotate: spins ? 360 : 0 }}
        transition={
          spins
            ? { repeat: Infinity, duration: 14, ease: "linear" }
            : { type: "spring", stiffness: 120, damping: 20 }
        }
        className="w-full h-full drop-shadow-xl"
      >
        <motion.path
          d={isPlaying ? COOKIE_PATH : CIRCLE_PATH}
          animate={{ d: isPlaying ? COOKIE_PATH : CIRCLE_PATH }}
          transition={{ type: "spring", stiffness: 320, damping: 26 }}
          fill="var(--md-sys-color-primary)"
        />
      </motion.svg>
      <span className="absolute inset-0 flex items-center justify-center text-[var(--md-sys-color-on-primary)]">
        {children}
      </span>
    </motion.button>
  );
};
