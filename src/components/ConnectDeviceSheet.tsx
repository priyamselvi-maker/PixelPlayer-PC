import React, { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { AnimatePresence, motion } from "framer-motion";
import { usePlayerStore } from "../store/usePlayerStore";
import type { DeviceCapabilities } from "../lib/types";
import { M3EConnectedGroup } from "./m3e/M3EConnectedGroup";
import { M3Slider } from "./M3Slider";
import { Icon } from "./Icon";

interface ConnectDeviceSheetProps {
  open: boolean;
  onClose: () => void;
}

/**
 * Android PixelPlayer floating rounded "Connect device" card
 * with segmented `CONTROLS | DEVICES` tabs.
 */
export const ConnectDeviceSheet: React.FC<ConnectDeviceSheetProps> = ({ open, onClose }) => {
  const { playback, setVolume, toggleMute, prefs, updatePrefs, togglePlayback, skipNext, skipPrevious, showToast } =
    usePlayerStore();
  const [tab, setTab] = useState<"controls" | "devices">("devices");
  const [caps, setCaps] = useState<DeviceCapabilities | null>(null);

  useEffect(() => {
    if (!open) return;
    void invoke<DeviceCapabilities>("get_device_capabilities").then(setCaps).catch(() => {});
  }, [open]);

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 z-[55] bg-black/35 backdrop-blur-[2px]"
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: -12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: -8 }}
            transition={{ type: "spring", stiffness: 420, damping: 32 }}
            className="fixed top-20 right-7 z-[56] w-[min(360px,90vw)] rounded-[28px] p-5 bg-[var(--md-sys-color-surface-container-high)]/95 backdrop-blur-2xl border border-[var(--md-sys-color-outline-variant)]/20 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display-expressive text-[20px] text-[var(--md-sys-color-on-surface)]">
                Connect device
              </h3>
              <button
                onClick={onClose}
                className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-[var(--md-sys-color-on-surface)]/10 cursor-pointer"
              >
                <Icon name="rounded_close" className="w-4 h-4" />
              </button>
            </div>

            <M3EConnectedGroup
              value={tab}
              onChange={(v) => setTab(v as "controls" | "devices")}
              className="w-full justify-center"
              options={[
                { id: "controls", label: "CONTROLS" },
                { id: "devices", label: "DEVICES" },
              ]}
            />

            {tab === "controls" ? (
              <div className="space-y-4 pt-1">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[12px]">
                    <span className="font-semibold">Volume</span>
                    <span className="tabular-nums text-[var(--md-sys-color-primary)] font-semibold">
                      {playback.isMuted ? "Muted" : `${Math.round(playback.volume * 100)}%`}
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <button onClick={() => void toggleMute()} className="cursor-pointer opacity-80 hover:opacity-100">
                      <Icon name="rounded_volume_down" className="w-4 h-4" />
                    </button>
                    <M3Slider
                      min={0}
                      max={1}
                      step={0.01}
                      value={playback.isMuted ? 0 : playback.volume}
                      onChange={(v) => void setVolume(v)}
                      className="flex-1"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <button onClick={() => void skipPrevious()} className="h-11 rounded-full bg-[var(--md-sys-color-surface-container-highest)] flex items-center justify-center cursor-pointer active:scale-95 transition-transform">
                    <Icon name="rounded_skip_previous_filled" className="w-5 h-5" />
                  </button>
                  <button onClick={() => void togglePlayback()} className="h-11 rounded-full bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] flex items-center justify-center cursor-pointer active:scale-95 transition-transform">
                    <Icon name={playback.isPlaying ? "rounded_pause_filled" : "rounded_play_arrow_filled"} className="w-5 h-5" />
                  </button>
                  <button onClick={() => void skipNext()} className="h-11 rounded-full bg-[var(--md-sys-color-surface-container-highest)] flex items-center justify-center cursor-pointer active:scale-95 transition-transform">
                    <Icon name="rounded_skip_next_filled" className="w-5 h-5" />
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-1.5 max-h-60 overflow-y-auto no-scrollbar">
                <button
                  onClick={() => {
                    updatePrefs({ outputDevice: "" });
                    showToast("Switched to System Default");
                  }}
                  className={`p-3 rounded-[18px] text-left flex items-center justify-between cursor-pointer transition-colors ${
                    !prefs.outputDevice
                      ? "bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] font-semibold"
                      : "bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-surface-container-highest)]"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-[13px] truncate">System Default</div>
                    <div className="text-[11px] opacity-75 truncate">{caps?.defaultDevice ?? "WASAPI Default"}</div>
                  </div>
                  {!prefs.outputDevice && <Icon name="rounded_check" className="w-4 h-4 shrink-0" />}
                </button>
                {(caps?.outputDevices ?? []).map((dev) => {
                  const active = prefs.outputDevice === dev;
                  return (
                    <button
                      key={dev}
                      onClick={() => {
                        updatePrefs({ outputDevice: dev });
                        showToast(`Output → ${dev}`);
                      }}
                      className={`p-3 rounded-[18px] text-left flex items-center justify-between cursor-pointer transition-colors ${
                        active
                          ? "bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] font-semibold"
                          : "bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-surface-container-highest)]"
                      }`}
                    >
                      <span className="text-[13px] truncate">{dev}</span>
                      {active && <Icon name="rounded_check" className="w-4 h-4 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
};
