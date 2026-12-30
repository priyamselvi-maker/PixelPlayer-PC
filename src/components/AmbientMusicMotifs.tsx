import React from "react";
import { motion } from "framer-motion";
import { Icon } from "./Icon";

interface AmbientMusicMotifsProps {
  active: boolean;
  isPlaying?: boolean;
  compact?: boolean;
}

/**
 * Airy, dynamically floating PixelPlayer music icons layer (ported from repo vector SVGs):
 * - ON by default in Lyrics & Immersive Lyrics (gracefully throttled only when Low-RAM mode is active)
 * - Two parallax depth planes: crisp foreground notes & softly blurred frosted background motifs
 * - Translucent HCT-tinted icons (opacity 0.14–0.26) drifting upward along organic buoyant paths
 * - Gently speeds up while playing and settles calmly when paused
 */
const MOTIFS = [
  { icon: "rounded_music_note", left: "7%", size: 46, opacity: 0.24, dur: 11, delay: 0, blur: 0, color: "var(--md-sys-color-primary)" },
  { icon: "ic_music_placeholder", left: "82%", size: 54, opacity: 0.20, dur: 14, delay: -3, blur: 0.8, color: "var(--md-sys-color-tertiary)" },
  { icon: "rounded_surround_sound", left: "16%", size: 40, opacity: 0.16, dur: 16, delay: -6, blur: 1.8, color: "var(--md-sys-color-primary)" },
  { icon: "rounded_album", left: "74%", size: 48, opacity: 0.17, dur: 15, delay: -9, blur: 1.4, color: "var(--md-sys-color-secondary)" },
  { icon: "rounded_lyrics", left: "90%", size: 36, opacity: 0.22, dur: 12, delay: -2, blur: 0.4, color: "var(--md-sys-color-tertiary)" },
  { icon: "rounded_headphones", left: "3%", size: 44, opacity: 0.18, dur: 17, delay: -5, blur: 1.2, color: "var(--md-sys-color-primary)" },
  { icon: "rounded_music_note", left: "48%", size: 32, opacity: 0.15, dur: 13, delay: -7, blur: 0.6, color: "var(--md-sys-color-secondary)" },
  { icon: "ic_music_placeholder", left: "62%", size: 38, opacity: 0.16, dur: 18, delay: -11, blur: 1.6, color: "var(--md-sys-color-primary)" },
];

export const AmbientMusicMotifs: React.FC<AmbientMusicMotifsProps> = ({
  active,
  isPlaying = true,
  compact = false,
}) => {
  if (!active) return null;
  const items = compact ? MOTIFS.slice(0, 5) : MOTIFS;

  return (
    <div className="absolute inset-0 overflow-hidden pointer-events-none select-none z-0">
      {items.map((m, i) => {
        const dur = isPlaying ? m.dur : m.dur * 2.1;
        return (
          <motion.div
            key={i}
            initial={{ y: "108%", opacity: 0, rotate: -14 }}
            animate={{
              y: ["108%", "-18%"],
              x: [0, i % 2 === 0 ? 22 : -22, i % 2 === 0 ? -12 : 14, 0],
              rotate: [-14, 16, -10, 12],
              opacity: [0, m.opacity, m.opacity * 0.9, 0],
            }}
            transition={{
              duration: dur,
              delay: m.delay,
              repeat: Infinity,
              ease: "linear",
            }}
            style={{
              position: "absolute",
              left: m.left,
              top: 0,
              width: compact ? Math.round(m.size * 0.78) : m.size,
              height: compact ? Math.round(m.size * 0.78) : m.size,
              color: m.color,
              filter: m.blur > 0 ? `blur(${m.blur}px)` : undefined,
              willChange: "transform, opacity",
            }}
          >
            <Icon name={m.icon} className="w-full h-full" />
          </motion.div>
        );
      })}
    </div>
  );
};

/**
 * Animated buoyant music-note pulse rendered during instrumental intros,
 * gaps between verses, and instrumental tracks.
 */
export const InstrumentalPulse: React.FC<{ isPlaying: boolean; label?: string }> = ({
  isPlaying,
  label,
}) => (
  <span className="inline-flex items-center gap-3 py-1.5 text-[var(--md-sys-color-primary)]">
    {[0, 0.2, 0.4].map((delay, idx) => (
      <motion.span
        key={idx}
        animate={
          isPlaying
            ? { y: [0, -10, 0], rotate: [-10, 12, -10], scale: [1, 1.24, 1], opacity: [0.6, 1, 0.6] }
            : { y: 0, rotate: 0, scale: 1, opacity: 0.6 }
        }
        transition={{
          duration: 1.15,
          delay,
          repeat: isPlaying ? Infinity : 0,
          ease: "easeInOut",
        }}
        className="inline-flex w-7 h-7 drop-shadow-sm"
      >
        <Icon name={idx === 1 ? "rounded_music_note" : "ic_music_placeholder"} className="w-full h-full" />
      </motion.span>
    ))}
    {label && <span className="text-[0.65em] font-semibold tracking-wide opacity-85 ml-1">{label}</span>}
  </span>
);
