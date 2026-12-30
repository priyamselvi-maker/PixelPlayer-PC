import React from "react";
import { AnimatePresence, motion } from "framer-motion";
import type { Track } from "../lib/types";
import { formatAudioChip, isHiRes } from "../lib/utils";
import { usePlayerStore } from "../store/usePlayerStore";
import { M3ESegmentedGroup } from "./m3e/M3ESegmentedGroup";
import { Icon } from "./Icon";

interface AudioInfoSheetProps {
  open: boolean;
  track: Track | null;
  onClose: () => void;
}

/** Direct port of PixelPlayer's `AudioInfoBottomSheet.kt`. */
export const AudioInfoSheet: React.FC<AudioInfoSheetProps> = ({ open, track, onClose }) => {
  const { setPlayerExpanded, setRoute, showToast } = usePlayerStore();
  if (!track) return null;

  const hiRes = isHiRes(track);
  const lossless = ["FLAC", "WAV", "ALAC", "AIFF"].includes(track.codec.toUpperCase());
  const tier = hiRes ? "Hi-Res Lossless" : lossless ? "Lossless" : "Lossy";
  const rows = [
    ["Codec", track.codec || "Unknown"],
    ["Bitrate", track.bitrate ? `${track.bitrate} kbps` : "—"],
    ["Sample Rate", track.sampleRate ? `${(track.sampleRate / 1000).toFixed(1)} kHz` : "—"],
    ["Bit Depth", track.bitDepth ? `${track.bitDepth}-bit` : "—"],
    ["Channels", track.channels ? (track.channels === 2 ? "Stereo (2 ch)" : `${track.channels} ch`) : "—"],
    ["ReplayGain / LUFS", track.replayGainTrack != null ? `${track.replayGainTrack > 0 ? "+" : ""}${track.replayGainTrack.toFixed(1)} dB` : "Not analyzed"],
    ["File Size", `${(track.fileSize / (1024 * 1024)).toFixed(2)} MB`],
  ];

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[76] bg-black/55 backdrop-blur-sm flex items-center justify-center p-6"
          onClick={onClose}
        >
          <motion.div
            initial={{ y: 28, scale: 0.96, opacity: 0 }}
            animate={{ y: 0, scale: 1, opacity: 1 }}
            exit={{ y: 20, scale: 0.96, opacity: 0 }}
            transition={{ type: "spring", stiffness: 380, damping: 32 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md max-h-[82vh] overflow-y-auto no-scrollbar rounded-[28px] p-6 bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)]/20 shadow-2xl"
          >
            <div className="flex items-center justify-between mb-5">
              <div className="flex items-center gap-4">
                <div className="w-16 h-16 rounded-[22px] flex items-center justify-center bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]">
                  <Icon name={hiRes ? "outline_high_quality" : "rounded_audio_file"} className="w-8 h-8" />
                </div>
                <div>
                  <div className="font-display-expressive text-[22px]">{tier}</div>
                  <div className="text-[12px] text-[var(--md-sys-color-on-surface-variant)]">{formatAudioChip(track)}</div>
                </div>
              </div>
              <button onClick={onClose} className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-[var(--md-sys-color-on-surface)]/10 cursor-pointer">
                <Icon name="rounded_close" className="w-4 h-4" />
              </button>
            </div>

            <M3ESegmentedGroup>
              {rows.map(([k, v]) => (
                <div key={k} className="flex items-center justify-between text-[13px] py-0.5">
                  <span className="text-[var(--md-sys-color-on-surface-variant)]">{k}</span>
                  <span className="font-medium font-mono">{v}</span>
                </div>
              ))}
              <div className="flex items-center justify-between gap-2 text-[12px] py-0.5">
                <span className="truncate opacity-80">{track.path}</span>
                <button
                  onClick={() => {
                    void navigator.clipboard?.writeText(track.path);
                    showToast("File path copied");
                  }}
                  className="h-7 px-3 rounded-full bg-[var(--md-sys-color-surface-container-highest)] cursor-pointer shrink-0 font-medium"
                >
                  Copy
                </button>
              </div>
            </M3ESegmentedGroup>

            <button
              onClick={() => {
                onClose();
                setPlayerExpanded(false);
                setRoute("equalizer");
              }}
              className="w-full h-11 rounded-full bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] font-semibold text-[13px] inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Icon name="rounded_surround_sound" className="w-4 h-4" />
              Open Equalizer
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
