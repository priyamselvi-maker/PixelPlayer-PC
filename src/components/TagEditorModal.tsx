import React, { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { open } from "@tauri-apps/plugin-dialog";
import { invoke } from "@tauri-apps/api/core";
import type { TagEditRequest, Track } from "../lib/types";
import { usePlayerStore } from "../store/usePlayerStore";
import { Artwork } from "./Artwork";
import { Icon } from "./Icon";

export const TagEditorModal: React.FC = () => {
  const { editingTrackId, setEditingTrackId, tracks, loadLibrary, showToast, refreshThemeForTrack, playback } =
    usePlayerStore();
  const track = tracks.find((t) => t.id === editingTrackId) ?? null;

  const [title, setTitle] = useState("");
  const [artist, setArtist] = useState("");
  const [album, setAlbum] = useState("");
  const [albumArtist, setAlbumArtist] = useState("");
  const [genre, setGenre] = useState("");
  const [year, setYear] = useState("");
  const [trackNo, setTrackNo] = useState("");
  const [coverPath, setCoverPath] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (track) {
      setTitle(track.title);
      setArtist(track.artist);
      setAlbum(track.album);
      setAlbumArtist(track.albumArtist);
      setGenre(track.genre);
      setYear(track.year ? String(track.year) : "");
      setTrackNo(track.trackNo ? String(track.trackNo) : "");
      setCoverPath(null);
      setError(null);
    }
  }, [track?.id]);

  const handlePickCover = async () => {
    const selected = await open({
      multiple: false,
      title: "Select Cover Artwork",
      filters: [{ name: "Images", extensions: ["jpg", "jpeg", "png", "webp"] }],
    });
    if (typeof selected === "string" && selected) {
      setCoverPath(selected);
    }
  };

  const handleSave = async () => {
    if (!track) return;
    setSaving(true);
    setError(null);
    try {
      const req: TagEditRequest = {
        trackId: track.id,
        title,
        artist,
        album,
        albumArtist,
        genre,
        year: year.trim() ? Number(year) || null : null,
        trackNo: trackNo.trim() ? Number(trackNo) || null : null,
        coverImagePath: coverPath,
      };
      const updated = await invoke<Track>("edit_track_tags", { req });
      await loadLibrary();
      if (playback.trackId === updated.id) {
        void refreshThemeForTrack(updated);
      }
      showToast("Saved tags to file");
      setEditingTrackId(null);
    } catch (e) {
      setError(typeof e === "string" ? e : String(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <AnimatePresence>
      {track && (
        <>
          <motion.div
            key="tag-bg"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setEditingTrackId(null)}
            className="fixed inset-0 top-9 bg-black/55 backdrop-blur-sm z-[70]"
          />
          <motion.div
            key="tag-modal"
            initial={{ opacity: 0, scale: 0.94, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 16 }}
            transition={{ type: "spring", stiffness: 420, damping: 32 }}
            className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[min(520px,92vw)] rounded-[var(--radius-seg-group)] bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)]/35 shadow-2xl p-6 z-[71] m3-surface-transition"
          >
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display-expressive text-[24px] text-[var(--md-sys-color-on-surface)]">
                Edit Tags
              </h2>
              <button
                onClick={() => setEditingTrackId(null)}
                className="w-8 h-8 rounded-full flex items-center justify-center text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] cursor-pointer"
              >
                <Icon name="rounded_close" className="w-5 h-5" />
              </button>
            </div>

            <div className="flex items-center gap-4 mb-4">
              <Artwork artHash={track.artHash} className="w-20 h-20 rounded-[var(--radius-md)]" />
              <div className="flex-1 min-w-0">
                <button
                  onClick={() => void handlePickCover()}
                  className="h-9 px-4 rounded-full text-[12px] font-semibold bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)] hover:brightness-110 cursor-pointer"
                >
                  {coverPath ? "Change Selected Cover" : "Replace Cover Art"}
                </button>
                <p className="text-[11px] text-[var(--md-sys-color-on-surface-variant)] truncate mt-1.5">
                  {coverPath ? `New cover: ${coverPath}` : track.path}
                </p>
              </div>
            </div>

            {error && (
              <div className="mb-3 p-2.5 rounded-xl text-[12px] bg-[var(--md-sys-color-error-container)]/40 text-[var(--md-sys-color-error)]">
                {error}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 mb-5">
              {[
                { label: "Title", val: title, set: setTitle, span: "col-span-2" },
                { label: "Artist", val: artist, set: setArtist, span: "" },
                { label: "Album Artist", val: albumArtist, set: setAlbumArtist, span: "" },
                { label: "Album", val: album, set: setAlbum, span: "col-span-2" },
                { label: "Genre", val: genre, set: setGenre, span: "" },
                { label: "Year", val: year, set: setYear, span: "" },
                { label: "Track #", val: trackNo, set: setTrackNo, span: "" },
              ].map((f) => (
                <label key={f.label} className={`flex flex-col gap-1 ${f.span}`}>
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--md-sys-color-on-surface-variant)]">
                    {f.label}
                  </span>
                  <input
                    type="text"
                    value={f.val}
                    onChange={(e) => f.set(e.target.value)}
                    className="h-9 px-3.5 rounded-xl text-[13px] bg-[var(--md-sys-color-surface-container-highest)] text-[var(--md-sys-color-on-surface)] outline-none focus:ring-2 focus:ring-[var(--md-sys-color-primary)]/50"
                  />
                </label>
              ))}
            </div>

            <div className="flex justify-end gap-2">
              <button
                onClick={() => setEditingTrackId(null)}
                className="h-9 px-4 rounded-full text-[13px] text-[var(--md-sys-color-on-surface-variant)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={() => void handleSave()}
                disabled={saving}
                className="h-9 px-6 rounded-full text-[13px] font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] hover:brightness-110 disabled:opacity-50 cursor-pointer"
              >
                {saving ? "Writing…" : "Save to File"}
              </button>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
};
