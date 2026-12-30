import React, { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { invoke } from "@tauri-apps/api/core";
import type { CueSheet } from "../lib/types";
import { usePlayerStore } from "../store/usePlayerStore";
import { formatTime } from "../lib/utils";
import { Icon } from "./Icon";

export type LibraryToolModal = null | "duplicates" | "hidden" | "merge" | "cue";

interface LibraryToolsModalProps {
  mode: LibraryToolModal;
  onClose: () => void;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export const LibraryToolsModal: React.FC<LibraryToolsModalProps> = ({ mode, onClose }) => {
  const {
    tracks,
    hiddenTracks,
    playlists,
    toggleTracksHidden,
    mergePlaylists,
    showToast,
  } = usePlayerStore();

  const [selectedMerge, setSelectedMerge] = useState<number[]>([]);
  const [mergeName, setMergeName] = useState("Merged Playlist");
  const [cueSheets, setCueSheets] = useState<CueSheet[]>([]);
  const [cueLoading, setCueLoading] = useState(false);

  useEffect(() => {
    if (mode === "cue") {
      setCueLoading(true);
      void invoke<CueSheet[]>("scan_cue_sheets")
        .then(setCueSheets)
        .catch(() => setCueSheets([]))
        .finally(() => setCueLoading(false));
    }
    if (mode === "merge") setSelectedMerge([]);
  }, [mode]);

  const duplicateGroups = useMemo(() => {
    if (mode !== "duplicates") return [];
    const map = new Map<string, typeof tracks>();
    for (const t of tracks) {
      const key = `${norm(t.title)}::${norm(t.artist)}::${Math.round(t.durationMs / 3000)}`;
      const list = map.get(key);
      if (list) list.push(t);
      else map.set(key, [t]);
    }
    return Array.from(map.values()).filter((g) => g.length > 1);
  }, [mode, tracks]);

  const handleMerge = async () => {
    if (selectedMerge.length < 2) {
      showToast("Pick at least 2 playlists to merge");
      return;
    }
    await mergePlaylists(selectedMerge, mergeName.trim() || "Merged Playlist");
    onClose();
  };

  return (
    <AnimatePresence>
      {mode && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[72] bg-black/55 backdrop-blur-sm flex items-center justify-center p-6"
          onClick={onClose}
        >
          <motion.div
            initial={{ scale: 0.94, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.95, opacity: 0 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl max-h-[80vh] flex flex-col rounded-[28px] p-6 bg-[var(--md-sys-color-surface-container-high)] border border-[var(--md-sys-color-outline-variant)]/25 shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between mb-4 shrink-0">
              <h2 className="font-display-expressive text-[24px]">
                {mode === "duplicates" && "Duplicate Songs"}
                {mode === "hidden" && "Hidden Songs"}
                {mode === "merge" && "Merge Playlists"}
                {mode === "cue" && "CUE Sheets"}
              </h2>
              <button onClick={onClose} className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-black/15 cursor-pointer">
                <Icon name="rounded_close" className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto no-scrollbar flex flex-col gap-2 text-[13px]">
              {mode === "duplicates" &&
                (duplicateGroups.length === 0 ? (
                  <p className="opacity-70 py-8 text-center">No duplicate tracks detected in your library.</p>
                ) : (
                  duplicateGroups.map((group, gi) => (
                    <div key={gi} className="p-3 rounded-2xl bg-[var(--md-sys-color-surface-container)] flex flex-col gap-1.5">
                      <div className="text-[11px] font-semibold text-[var(--md-sys-color-primary)]">
                        {group[0].title} — {group[0].artist} ({group.length} copies)
                      </div>
                      {group.map((t) => (
                        <div key={t.id} className="flex items-center justify-between gap-2 text-[11.5px]">
                          <span className="truncate opacity-80">{t.codec} · {t.bitrate ?? "?"} kbps · {formatTime(t.durationMs)}</span>
                          <button
                            onClick={() => void toggleTracksHidden([t.id], true)}
                            className="h-6 px-2.5 rounded-full bg-[var(--md-sys-color-surface-container-highest)] hover:bg-[var(--md-sys-color-error-container)]/50 cursor-pointer shrink-0"
                          >
                            Hide
                          </button>
                        </div>
                      ))}
                    </div>
                  ))
                ))}

              {mode === "hidden" &&
                (hiddenTracks.length === 0 ? (
                  <p className="opacity-70 py-8 text-center">No hidden songs. Use Multi-Select or Duplicate Finder to hide tracks.</p>
                ) : (
                  hiddenTracks.map((t) => (
                    <div key={t.id} className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[var(--md-sys-color-surface-container)]">
                      <div className="min-w-0">
                        <div className="font-semibold truncate">{t.title}</div>
                        <div className="text-[11px] opacity-70 truncate">{t.artist}</div>
                      </div>
                      <button
                        onClick={() => void toggleTracksHidden([t.id], false)}
                        className="h-7 px-3 rounded-full text-[11px] font-semibold bg-[var(--md-sys-color-primary-container)] cursor-pointer"
                      >
                        Restore
                      </button>
                    </div>
                  ))
                ))}

              {mode === "merge" && (
                <>
                  <input
                    type="text"
                    value={mergeName}
                    onChange={(e) => setMergeName(e.target.value)}
                    placeholder="New merged playlist name"
                    className="h-10 px-4 rounded-full bg-[var(--md-sys-color-surface-container-highest)] outline-none mb-2"
                  />
                  {playlists.map((pl) => {
                    const checked = selectedMerge.includes(pl.id);
                    return (
                      <label key={pl.id} className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--md-sys-color-surface-container)] cursor-pointer">
                        <span>{pl.name} <span className="opacity-60">({pl.songCount})</span></span>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSelectedMerge((prev) =>
                              checked ? prev.filter((id) => id !== pl.id) : [...prev, pl.id],
                            )
                          }
                        />
                      </label>
                    );
                  })}
                  <button
                    onClick={() => void handleMerge()}
                    className="mt-3 h-10 rounded-full font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] cursor-pointer"
                  >
                    Merge {selectedMerge.length} Playlists
                  </button>
                </>
              )}

              {mode === "cue" &&
                (cueLoading ? (
                  <p className="opacity-70 py-8 text-center">Scanning watched folders for .cue sheets…</p>
                ) : cueSheets.length === 0 ? (
                  <p className="opacity-70 py-8 text-center">No .cue sheets found inside your watched folders.</p>
                ) : (
                  cueSheets.map((s) => (
                    <div key={s.cuePath} className="p-3 rounded-2xl bg-[var(--md-sys-color-surface-container)]">
                      <div className="font-semibold">{s.album}</div>
                      <div className="text-[11px] opacity-70 mb-2">{s.performer || "Various"} · {s.tracks.length} tracks</div>
                      <div className="flex flex-col gap-1 text-[11.5px]">
                        {s.tracks.slice(0, 12).map((t) => (
                          <div key={t.trackNo} className="flex justify-between gap-2 opacity-85">
                            <span className="truncate">{t.trackNo}. {t.title}</span>
                            <span className="font-mono opacity-65">{formatTime(t.startMs)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))
                ))}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
