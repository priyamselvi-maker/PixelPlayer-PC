import React, { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { invoke } from "@tauri-apps/api/core";
import { usePlayerStore } from "../store/usePlayerStore";
import { Icon } from "./Icon";

interface BulkTagEditorModalProps {
  open: boolean;
  trackIds: number[];
  onClose: () => void;
  onDone: () => void;
}

export const BulkTagEditorModal: React.FC<BulkTagEditorModalProps> = ({
  open,
  trackIds,
  onClose,
  onDone,
}) => {
  const { loadLibrary, showToast } = usePlayerStore();
  const [artist, setArtist] = useState("");
  const [album, setAlbum] = useState("");
  const [albumArtist, setAlbumArtist] = useState("");
  const [genre, setGenre] = useState("");
  const [year, setYear] = useState("");
  const [saving, setSaving] = useState(false);

  const handleApply = async () => {
    if (trackIds.length === 0) return;
    setSaving(true);
    try {
      const count = await invoke<number>("bulk_edit_tags", {
        req: {
          trackIds,
          artist: artist.trim() || null,
          album: album.trim() || null,
          albumArtist: albumArtist.trim() || null,
          genre: genre.trim() || null,
          year: year.trim() ? Number(year) : null,
        },
      });
      await loadLibrary();
      showToast(`Updated tags on ${count} tracks`);
      onDone();
      onClose();
    } catch (e) {
      showToast(String(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[75] bg-black/55 backdrop-blur-sm flex items-center justify-center p-6"
          onClick={onClose}
        >
          <motion.div
            initial={{ scale: 0.94, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.95, opacity: 0 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-[28px] p-6 bg-[var(--md-sys-color-surface-container-high)] border border-[var(--md-sys-color-outline-variant)]/25 shadow-2xl"
          >
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="font-display-expressive text-[22px]">Batch Tag Editor</h2>
                <p className="text-[12px] opacity-70">
                  Leave a field blank to keep each track&apos;s existing value ({trackIds.length} selected)
                </p>
              </div>
              <button onClick={onClose} className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-black/15 cursor-pointer">
                <Icon name="rounded_close" className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-col gap-2.5 text-[13px]">
              <input value={artist} onChange={(e) => setArtist(e.target.value)} placeholder="Artist (optional)" className="h-10 px-4 rounded-xl bg-[var(--md-sys-color-surface-container-highest)] outline-none" />
              <input value={album} onChange={(e) => setAlbum(e.target.value)} placeholder="Album (optional)" className="h-10 px-4 rounded-xl bg-[var(--md-sys-color-surface-container-highest)] outline-none" />
              <input value={albumArtist} onChange={(e) => setAlbumArtist(e.target.value)} placeholder="Album Artist (optional)" className="h-10 px-4 rounded-xl bg-[var(--md-sys-color-surface-container-highest)] outline-none" />
              <div className="grid grid-cols-2 gap-2">
                <input value={genre} onChange={(e) => setGenre(e.target.value)} placeholder="Genre" className="h-10 px-4 rounded-xl bg-[var(--md-sys-color-surface-container-highest)] outline-none" />
                <input value={year} onChange={(e) => setYear(e.target.value)} placeholder="Year" type="number" className="h-10 px-4 rounded-xl bg-[var(--md-sys-color-surface-container-highest)] outline-none" />
              </div>
            </div>

            <div className="flex justify-end gap-2 mt-5">
              <button onClick={onClose} className="h-9 px-4 rounded-full text-[12px] bg-[var(--md-sys-color-surface-container-highest)] cursor-pointer">
                Cancel
              </button>
              <button
                disabled={saving}
                onClick={() => void handleApply()}
                className="h-9 px-5 rounded-full text-[12px] font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] cursor-pointer disabled:opacity-60"
              >
                {saving ? "Saving…" : "Apply to Selected"}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
