import React, { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { AnimatePresence, motion } from "framer-motion";
import type { AppUpdateInfo } from "../lib/types";
import { usePlayerStore } from "../store/usePlayerStore";
import { Icon } from "./Icon";

export const UpdateDialog: React.FC = () => {
  const { availableUpdate, setAvailableUpdate, showToast } = usePlayerStore();
  const [installing, setInstalling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ stage: string; pct: number } | null>(null);

  useEffect(() => {
    const unlisten = listen<{ stage: string; pct: number }>("update-download-progress", (e) => {
      setProgress(e.payload);
    });
    return () => {
      void unlisten.then((u) => u());
    };
  }, []);

  const handleInstall = async () => {
    if (!availableUpdate?.setupUrl || !availableUpdate.setupName || !availableUpdate.sumsUrl) {
      showToast("Installer asset missing from release — download from GitHub Releases");
      return;
    }
    setInstalling(true);
    setError(null);
    setProgress({ stage: "downloading", pct: 0 });
    try {
      await invoke("download_and_install_update", {
        setupUrl: availableUpdate.setupUrl,
        setupName: availableUpdate.setupName,
        sumsUrl: availableUpdate.sumsUrl,
      });
    } catch (e) {
      setError(String(e));
      setInstalling(false);
      setProgress(null);
    }
  };

  return (
    <AnimatePresence>
      {availableUpdate && availableUpdate.hasUpdate && (
        <motion.div
          key="update-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={() => !installing && setAvailableUpdate(null)}
          className="fixed inset-0 z-[88] bg-black/50 backdrop-blur-sm flex items-center justify-center p-5"
        >
          <motion.div
            initial={{ scale: 0.94, y: 18, opacity: 0 }}
            animate={{ scale: 1, y: 0, opacity: 1 }}
            exit={{ scale: 0.96, y: 10, opacity: 0 }}
            transition={{ type: "spring", stiffness: 360, damping: 30 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-[30px] p-6 bg-[var(--md-sys-color-surface-container-high)] border border-[var(--md-sys-color-outline-variant)]/25 shadow-2xl flex flex-col gap-4"
          >
            <div className="flex items-start gap-3">
              <div className="w-12 h-12 rounded-[16px] bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] flex items-center justify-center shrink-0">
                <Icon name="rounded_download" className="w-6 h-6" />
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="font-display-expressive text-[24px] text-[var(--md-sys-color-on-surface)]">
                  Update Available
                </h2>
                <p className="text-[12.5px] text-[var(--md-sys-color-on-surface-variant)] mt-0.5">
                  PixelPlayer PC <span className="font-mono">{availableUpdate.currentVersion}</span> →{" "}
                  <span className="font-mono font-bold text-[var(--md-sys-color-primary)]">
                    {availableUpdate.latestVersion}
                  </span>
                </p>
              </div>
            </div>

            <div className="max-h-48 overflow-y-auto no-scrollbar rounded-[20px] p-4 bg-[var(--md-sys-color-surface-container)] text-[12px] leading-relaxed text-[var(--md-sys-color-on-surface-variant)] whitespace-pre-wrap">
              {availableUpdate.releaseNotes.trim() || "Bug fixes, performance improvements, and visual polish."}
            </div>

            {progress && (
              <div className="flex flex-col gap-1.5">
                <div className="flex justify-between text-[11px] font-medium text-[var(--md-sys-color-on-surface-variant)]">
                  <span>
                    {progress.stage === "verifying"
                      ? "Verifying SHA-256 checksum…"
                      : progress.stage === "launching"
                        ? "Launching verified installer…"
                        : "Downloading verified installer…"}
                  </span>
                  <span className="font-mono tabular-nums">{progress.pct}%</span>
                </div>
                <div className="h-2.5 rounded-full bg-[var(--md-sys-color-surface-container-highest)] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[var(--md-sys-color-primary)] transition-[width] duration-150"
                    style={{ width: `${Math.max(4, Math.min(100, progress.pct))}%` }}
                  />
                </div>
              </div>
            )}

            {error && (
              <div className="p-3 rounded-2xl text-[12px] bg-[var(--md-sys-color-error-container)]/40 text-[var(--md-sys-color-error)]">
                {error}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                disabled={installing}
                onClick={() => setAvailableUpdate(null)}
                className="h-10 px-5 rounded-full text-[13px] font-medium bg-[var(--md-sys-color-surface-container-highest)] text-[var(--md-sys-color-on-surface)] cursor-pointer disabled:opacity-45"
              >
                Later
              </button>
              <button
                disabled={installing}
                onClick={() => void handleInstall()}
                className="h-10 px-6 rounded-full text-[13px] font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] cursor-pointer disabled:opacity-60 inline-flex items-center gap-2 hover:brightness-110 transition-all"
              >
                {installing && (
                  <span className="w-3.5 h-3.5 border-2 border-current border-t-transparent rounded-full animate-spin" />
                )}
                {installing ? "Updating…" : "Download & Install Update"}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export type { AppUpdateInfo };
