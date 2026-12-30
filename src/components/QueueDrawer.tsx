import React, { useMemo, useState } from "react";
import { AnimatePresence, motion, Reorder } from "framer-motion";
import { usePlayerStore } from "../store/usePlayerStore";
import { formatTime } from "../lib/utils";
import { Artwork } from "./Artwork";
import { Icon } from "./Icon";

export const QueueDrawer: React.FC = () => {
  const {
    queueOpen,
    setQueueOpen,
    queueIds,
    tracks,
    playback,
    playTrack,
    removeTrackFromQueue,
    clearQueue,
    reorderQueue,
    saveQueueAsPlaylist,
  } = usePlayerStore();

  const [saving, setSaving] = useState(false);
  const [playlistName, setPlaylistName] = useState("");

  const trackMap = useMemo(() => {
    const m = new Map<number, (typeof tracks)[number]>();
    for (const t of tracks) m.set(t.id, t);
    return m;
  }, [tracks]);

  // Deduplicate keys cleanly for Reorder.Group by wrapping with position key only if unique IDs exist
  const uniqueOrderIds = useMemo(() => {
    const seen = new Set<number>();
    const out: number[] = [];
    for (const id of queueIds) {
      if (trackMap.has(id) && !seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
    return out;
  }, [queueIds, trackMap]);

  const handleSave = async () => {
    const trimmed = playlistName.trim();
    if (!trimmed) return;
    await saveQueueAsPlaylist(trimmed);
    setPlaylistName("");
    setSaving(false);
  };

  return (
    <AnimatePresence>
      {queueOpen && (
        <>
          <motion.div
            key="queue-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setQueueOpen(false)}
            className="fixed inset-0 top-9 bg-black/35 backdrop-blur-[2px] z-[60]"
          />
          <motion.aside
            key="queue-drawer"
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", stiffness: 400, damping: 36 }}
            className="fixed top-9 right-0 bottom-0 w-[min(390px,92vw)] bg-[var(--md-sys-color-surface-container-low)] border-l border-[var(--md-sys-color-outline-variant)]/25 shadow-2xl z-[61] flex flex-col m3-surface-transition"
          >
            {/* Header */}
            <div className="px-5 pt-5 pb-3 flex items-center justify-between border-b border-[var(--md-sys-color-outline-variant)]/20 shrink-0">
              <div>
                <h2 className="font-display-expressive text-[22px] text-[var(--md-sys-color-on-surface)]">
                  Up Next
                </h2>
                <p className="text-[11px] text-[var(--md-sys-color-on-surface-variant)] mt-0.5">
                  {uniqueOrderIds.length} tracks · Drag rows to reorder
                </p>
              </div>
              <button
                onClick={() => setQueueOpen(false)}
                className="w-9 h-9 rounded-full flex items-center justify-center text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] cursor-pointer"
                aria-label="Close queue"
              >
                <Icon name="rounded_close" className="w-5 h-5" />
              </button>
            </div>

            {/* Action bar */}
            <div className="px-4 py-2.5 flex items-center gap-2 border-b border-[var(--md-sys-color-outline-variant)]/15 shrink-0">
              <button
                onClick={() => setSaving((s) => !s)}
                disabled={uniqueOrderIds.length === 0}
                className="h-8 px-3 rounded-full text-[12px] font-medium inline-flex items-center gap-1.5 bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] hover:brightness-110 disabled:opacity-45 cursor-pointer"
              >
                <Icon name="rounded_playlist_add" className="w-4 h-4" />
                Save as Playlist
              </button>
              <button
                onClick={() => clearQueue()}
                disabled={uniqueOrderIds.length <= 1}
                className="h-8 px-3 rounded-full text-[12px] font-medium inline-flex items-center gap-1.5 bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-error)] disabled:opacity-40 cursor-pointer ml-auto"
              >
                <Icon name="rounded_delete" className="w-3.5 h-3.5" />
                Clear
              </button>
            </div>

            {/* Inline save as playlist form */}
            <AnimatePresence>
              {saving && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  className="overflow-hidden border-b border-[var(--md-sys-color-outline-variant)]/15 shrink-0"
                >
                  <div className="p-3 flex items-center gap-2 bg-[var(--md-sys-color-surface-container)]">
                    <input
                      type="text"
                      value={playlistName}
                      onChange={(e) => setPlaylistName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") void handleSave();
                      }}
                      placeholder="Playlist name…"
                      autoFocus
                      className="flex-1 h-8 px-3 rounded-full text-[12px] bg-[var(--md-sys-color-surface-container-highest)] text-[var(--md-sys-color-on-surface)] outline-none focus:ring-1 focus:ring-[var(--md-sys-color-primary)]"
                    />
                    <button
                      onClick={() => void handleSave()}
                      className="h-8 px-3 rounded-full text-[12px] font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] cursor-pointer"
                    >
                      Save
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Draggable queue list */}
            <div className="flex-1 overflow-y-auto px-3 py-2">
              {uniqueOrderIds.length === 0 ? (
                <div className="h-44 flex flex-col items-center justify-center text-[var(--md-sys-color-on-surface-variant)]/70">
                  <Icon name="rounded_queue_music" className="w-9 h-9 mb-2" />
                  <p className="text-[13px]">Your queue is empty.</p>
                </div>
              ) : (
                <Reorder.Group
                  axis="y"
                  values={uniqueOrderIds}
                  onReorder={(newOrder) => reorderQueue(newOrder)}
                  className="flex flex-col gap-1"
                >
                  {uniqueOrderIds.map((id) => {
                    const t = trackMap.get(id);
                    if (!t) return null;
                    const isCurrent = playback.trackId === t.id;
                    return (
                      <Reorder.Item
                        key={id}
                        value={id}
                        whileDrag={{
                          scale: 1.02,
                          boxShadow: "0 12px 28px rgba(0,0,0,0.35)",
                          zIndex: 10,
                        }}
                        className={`flex items-center gap-2.5 p-2 rounded-[var(--radius-md)] cursor-grab active:cursor-grabbing group transition-colors ${
                          isCurrent
                            ? "bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]"
                            : "bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface)]"
                        }`}
                      >
                        <div className="flex flex-col items-center justify-center w-4 opacity-40 group-hover:opacity-80 shrink-0 select-none">
                          <span className="w-3 h-[1.5px] bg-current rounded-full mb-[3px]" />
                          <span className="w-3 h-[1.5px] bg-current rounded-full mb-[3px]" />
                          <span className="w-3 h-[1.5px] bg-current rounded-full" />
                        </div>

                        <button
                          onClick={() => void playTrack(t.id)}
                          className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <Artwork artHash={t.artHash} artVersion={t.artVersion} className="w-9 h-9 rounded-[10px]" />
                          <div className="min-w-0 flex-1">
                            <div className="text-[13px] font-semibold truncate">{t.title}</div>
                            <div className="text-[11px] opacity-75 truncate">{t.artist}</div>
                          </div>
                        </button>

                        <span className="text-[11px] tabular-nums opacity-65 shrink-0">
                          {formatTime(t.durationMs)}
                        </span>

                        <button
                          onClick={() => removeTrackFromQueue(id)}
                          className="w-7 h-7 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-80 hover:!opacity-100 hover:bg-black/15 cursor-pointer shrink-0"
                          title="Remove from queue"
                        >
                          <Icon name="rounded_close" className="w-3.5 h-3.5" />
                        </button>
                      </Reorder.Item>
                    );
                  })}
                </Reorder.Group>
              )}
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
};
