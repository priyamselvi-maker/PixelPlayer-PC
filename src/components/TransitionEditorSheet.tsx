import React, { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { AnimatePresence, motion } from "framer-motion";
import { usePlayerStore } from "../store/usePlayerStore";
import { Icon } from "./Icon";
import { M3Slider } from "./M3Slider";
import { M3EConnectedGroup } from "./m3e/M3EConnectedGroup";

type CurveType = "equal_power" | "linear" | "smooth_s";

export const TransitionEditorSheet: React.FC = () => {
  const {
    transitionEditingTrackId,
    setTransitionEditingTrackId,
    tracks,
    prefs,
    syncGaplessNext,
    showToast,
  } = usePlayerStore();

  const track = tracks.find((t) => t.id === transitionEditingTrackId) ?? null;
  const maxSafeSecs = track ? Math.max(0.5, Math.min(12, Math.floor((track.durationMs / 3000) * 2) / 2)) : 12;

  const [crossfadeSecs, setCrossfadeSecs] = useState(0);
  const [curve, setCurve] = useState<CurveType>("equal_power");
  const [hasOverride, setHasOverride] = useState(false);

  useEffect(() => {
    if (transitionEditingTrackId == null) return;
    void invoke<[number, string] | null>("get_track_transition", { trackId: transitionEditingTrackId })
      .then((res) => {
        if (res) {
          setCrossfadeSecs(res[0]);
          setCurve((res[1] as CurveType) || "equal_power");
          setHasOverride(true);
        } else {
          setCrossfadeSecs(prefs.crossfadeSecs);
          setCurve("equal_power");
          setHasOverride(false);
        }
      })
      .catch(() => {});
  }, [transitionEditingTrackId, prefs.crossfadeSecs]);

  const handleSave = async () => {
    if (transitionEditingTrackId == null) return;
    const clamped = Math.min(crossfadeSecs, maxSafeSecs);
    try {
      await invoke("save_track_transition", {
        trackId: transitionEditingTrackId,
        crossfadeSecs: clamped,
        curve,
      });
      setHasOverride(true);
      syncGaplessNext();
      showToast(`Saved transition (${clamped.toFixed(1)}s · ${curve.replace("_", " ")})`);
      setTransitionEditingTrackId(null);
    } catch (e) {
      showToast(String(e));
    }
  };

  const handleClear = async () => {
    if (transitionEditingTrackId == null) return;
    try {
      await invoke("delete_track_transition", { trackId: transitionEditingTrackId });
      setHasOverride(false);
      syncGaplessNext();
      showToast("Cleared custom track transition");
      setTransitionEditingTrackId(null);
    } catch (e) {
      showToast(String(e));
    }
  };

  // Preview fade-out & fade-in SVG paths
  const w = 360;
  const h = 88;
  const buildPath = (isIn: boolean) => {
    const pts: string[] = [];
    for (let i = 0; i <= 40; i++) {
      const t = i / 40;
      let g = 1;
      if (curve === "linear") {
        g = isIn ? t : 1 - t;
      } else if (curve === "smooth_s") {
        const s = t * t * (3 - 2 * t);
        g = isIn ? s : 1 - s;
      } else {
        g = isIn ? Math.sin((t * Math.PI) / 2) : Math.cos((t * Math.PI) / 2);
      }
      const x = 12 + t * (w - 24);
      const y = h - 12 - g * (h - 24);
      pts.push(`${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`);
    }
    return pts.join(" ");
  };

  return (
    <AnimatePresence>
      {transitionEditingTrackId != null && track && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={() => setTransitionEditingTrackId(null)}
          className="fixed inset-0 z-[70] bg-black/55 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 18 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ type: "spring", stiffness: 420, damping: 32 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-[28px] p-6 bg-[var(--md-sys-color-surface-container-high)] border border-[var(--md-sys-color-outline-variant)]/25 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="font-display-expressive text-[22px] text-[var(--md-sys-color-on-surface)]">
                  Track Transition
                </h2>
                <p className="text-[12px] text-[var(--md-sys-color-on-surface-variant)] truncate">
                  {track.title} · {track.artist}
                </p>
              </div>
              <button
                onClick={() => setTransitionEditingTrackId(null)}
                className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-[var(--md-sys-color-on-surface)]/10 cursor-pointer"
              >
                <Icon name="rounded_close" className="w-5 h-5" />
              </button>
            </div>

            {/* Live Curve Preview */}
            <div className="rounded-[20px] p-3 bg-[var(--md-sys-color-surface-container)]">
              <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-22">
                <path
                  d={buildPath(false)}
                  fill="none"
                  stroke="var(--md-sys-color-tertiary)"
                  strokeWidth={2.5}
                  strokeLinecap="round"
                />
                <path
                  d={buildPath(true)}
                  fill="none"
                  stroke="var(--md-sys-color-primary)"
                  strokeWidth={2.5}
                  strokeLinecap="round"
                />
              </svg>
              <div className="flex justify-between text-[10px] opacity-65 px-2">
                <span>Current track fade-out</span>
                <span>Next track fade-in</span>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between text-[12px]">
                <span className="font-semibold">Crossfade Overlap</span>
                <span className="font-semibold tabular-nums text-[var(--md-sys-color-primary)]">
                  {crossfadeSecs < 0.3 ? "Gapless (Off)" : `${crossfadeSecs.toFixed(1)} s`}
                </span>
              </div>
              <M3Slider
                min={0}
                max={12}
                step={0.5}
                value={crossfadeSecs}
                onChange={setCrossfadeSecs}
              />
              {crossfadeSecs > maxSafeSecs && (
                <p className="text-[10px] text-[var(--md-sys-color-tertiary)]">
                  Auto-clamped to {maxSafeSecs.toFixed(1)} s (≤ 1/3 of track duration) during playback.
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <div className="text-[12px] font-semibold">Fade Curve</div>
              <M3EConnectedGroup
                value={curve}
                onChange={(v) => setCurve(v as CurveType)}
                options={[
                  { id: "equal_power", label: "Equal Power" },
                  { id: "linear", label: "Linear" },
                  { id: "smooth_s", label: "Smooth S" },
                ]}
              />
            </div>

            <div className="flex items-center justify-between pt-2">
              {hasOverride ? (
                <button
                  onClick={() => void handleClear()}
                  className="h-9 px-4 rounded-full text-[12px] font-medium text-[var(--md-sys-color-error)] bg-[var(--md-sys-color-error-container)]/35 cursor-pointer"
                >
                  Use Global Default
                </button>
              ) : (
                <span className="text-[11px] opacity-60">Using global default</span>
              )}
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setTransitionEditingTrackId(null)}
                  className="h-9 px-4 rounded-full text-[12px] text-[var(--md-sys-color-on-surface-variant)] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  onClick={() => void handleSave()}
                  className="h-9 px-5 rounded-full text-[12px] font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] cursor-pointer"
                >
                  Save
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
