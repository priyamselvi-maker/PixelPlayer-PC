import React, { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { invoke } from "@tauri-apps/api/core";
import type { Track } from "../lib/types";
import { usePlayerStore } from "../store/usePlayerStore";
import { Artwork } from "./Artwork";
import { Icon } from "./Icon";

export interface TrackContextMenuState {
  track: Track;
  x: number;
  y: number;
  queueIds?: number[];
}

interface TrackContextMenuProps {
  menu: TrackContextMenuState | null;
  onClose: () => void;
  onFetchCover?: (trackId: number) => void;
}

export const TrackContextMenu: React.FC<TrackContextMenuProps> = ({
  menu,
  onClose,
  onFetchCover,
}) => {
  const {
    playTrack,
    playNextInQueue,
    addToQueue,
    toggleFavorite,
    playlists,
    addSongsToPlaylist,
    createPlaylist,
    setEditingTrackId,
    setTransitionEditingTrackId,
    showToast,
  } = usePlayerStore();
  const [playlistSub, setPlaylistSub] = useState(false);

  useEffect(() => {
    setPlaylistSub(false);
  }, [menu?.track.id]);

  useEffect(() => {
    if (!menu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const onClick = () => onClose();
    window.addEventListener("keydown", onKey);
    window.addEventListener("click", onClick);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("click", onClick);
    };
  }, [menu, onClose]);

  const clampedX = menu ? Math.min(menu.x, window.innerWidth - 252) : 0;
  const clampedY = menu ? Math.min(menu.y, window.innerHeight - 400) : 0;

  return (
    <AnimatePresence>
      {menu && (
        <motion.div
          key={`ctx-${menu.track.id}-${menu.x}-${menu.y}`}
          initial={{ opacity: 0, scale: 0.94, y: -4 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.94 }}
          transition={{ duration: 0.12 }}
          style={{ left: Math.max(8, clampedX), top: Math.max(40, clampedY) }}
          onClick={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.preventDefault()}
          className="fixed z-[90] w-[240px] rounded-[24px] p-2 bg-[var(--md-sys-color-surface-container-high)]/96 backdrop-blur-2xl border border-[var(--md-sys-color-outline-variant)]/25 shadow-2xl text-[12.5px] text-[var(--md-sys-color-on-surface)]"
        >
          {/* Mini Track Header */}
          <div className="flex items-center gap-2.5 px-2.5 py-2 mb-1 border-b border-[var(--md-sys-color-outline-variant)]/15">
            <Artwork artHash={menu.track.artHash} artVersion={menu.track.artVersion} className="w-9 h-9 rounded-[10px] shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="font-semibold truncate leading-tight">{menu.track.title}</div>
              <div className="text-[11px] opacity-70 truncate">{menu.track.artist}</div>
            </div>
          </div>

          {!playlistSub ? (
            <div className="flex flex-col gap-0.5">
              <button
                onClick={() => {
                  void playTrack(menu.track.id, menu.queueIds);
                  onClose();
                }}
                className="h-8.5 px-3 rounded-full flex items-center gap-2.5 hover:bg-[var(--md-sys-color-on-surface)]/10 cursor-pointer text-left"
              >
                <Icon name="rounded_play_arrow_filled" className="w-4 h-4 text-[var(--md-sys-color-primary)]" />
                Play Now
              </button>
              <button
                onClick={() => {
                  playNextInQueue(menu.track.id);
                  onClose();
                }}
                className="h-8.5 px-3 rounded-full flex items-center gap-2.5 hover:bg-[var(--md-sys-color-on-surface)]/10 cursor-pointer text-left"
              >
                <Icon name="rounded_playlist_play" className="w-4 h-4 opacity-75" />
                Play Next
              </button>
              <button
                onClick={() => {
                  addToQueue(menu.track.id);
                  onClose();
                }}
                className="h-8.5 px-3 rounded-full flex items-center gap-2.5 hover:bg-[var(--md-sys-color-on-surface)]/10 cursor-pointer text-left"
              >
                <Icon name="rounded_queue_music" className="w-4 h-4 opacity-75" />
                Add to Queue
              </button>
              <button
                onClick={() => {
                  void toggleFavorite(menu.track.id);
                  onClose();
                }}
                className="h-8.5 px-3 rounded-full flex items-center gap-2.5 hover:bg-[var(--md-sys-color-on-surface)]/10 cursor-pointer text-left"
              >
                <Icon name={menu.track.isFavorite ? "round_favorite" : "round_favorite_border"} className="w-4 h-4 text-[var(--md-sys-color-primary)]" />
                {menu.track.isFavorite ? "Remove from Favorites" : "Add to Favorites"}
              </button>
              <button
                onClick={() => setPlaylistSub(true)}
                className="h-8.5 px-3 rounded-full flex items-center justify-between hover:bg-[var(--md-sys-color-on-surface)]/10 cursor-pointer text-left"
              >
                <span className="flex items-center gap-2.5">
                  <Icon name="rounded_playlist_add" className="w-4 h-4 opacity-75" />
                  Add to Playlist
                </span>
                <Icon name="rounded_chevron_right" className="w-3.5 h-3.5 opacity-60" />
              </button>

              <div className="my-1 border-t border-[var(--md-sys-color-outline-variant)]/15" />

              <button
                onClick={() => {
                  setEditingTrackId(menu.track.id);
                  onClose();
                }}
                className="h-8.5 px-3 rounded-full flex items-center gap-2.5 hover:bg-[var(--md-sys-color-on-surface)]/10 cursor-pointer text-left"
              >
                <Icon name="rounded_edit" className="w-4 h-4 opacity-75" />
                Edit Tags &amp; Cover
              </button>
              {onFetchCover && (
                <button
                  onClick={() => {
                    onFetchCover(menu.track.id);
                    onClose();
                  }}
                  className="h-8.5 px-3 rounded-full flex items-center gap-2.5 hover:bg-[var(--md-sys-color-on-surface)]/10 cursor-pointer text-left"
                >
                  <Icon name="rounded_album" className="w-4 h-4 opacity-75" />
                  Fetch Official Cover
                </button>
              )}
              <button
                onClick={() => {
                  setTransitionEditingTrackId(menu.track.id);
                  onClose();
                }}
                className="h-8.5 px-3 rounded-full flex items-center gap-2.5 hover:bg-[var(--md-sys-color-on-surface)]/10 cursor-pointer text-left"
              >
                <Icon name="rounded_tune" className="w-4 h-4 opacity-75" />
                Track Transition
              </button>
              <button
                onClick={() => {
                  void invoke("reveal_in_explorer", { path: menu.track.path }).catch((e) =>
                    showToast(`Explorer: ${String(e)}`),
                  );
                  onClose();
                }}
                className="h-8.5 px-3 rounded-full flex items-center gap-2.5 hover:bg-[var(--md-sys-color-on-surface)]/10 cursor-pointer text-left"
              >
                <Icon name="rounded_folder_open" className="w-4 h-4 opacity-75" />
                Show in File Explorer
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-0.5 max-h-60 overflow-y-auto no-scrollbar">
              <button
                onClick={() => setPlaylistSub(false)}
                className="h-8 px-2.5 rounded-full flex items-center gap-2 text-[11.5px] font-semibold opacity-75 hover:bg-[var(--md-sys-color-on-surface)]/10 cursor-pointer"
              >
                <Icon name="rounded_arrow_back" className="w-3.5 h-3.5" />
                Back
              </button>
              {playlists.map((p) => (
                <button
                  key={p.id}
                  onClick={() => {
                    void addSongsToPlaylist(p.id, [menu.track.id]);
                    onClose();
                  }}
                  className="h-8 px-3 rounded-full text-left truncate hover:bg-[var(--md-sys-color-primary-container)] hover:text-[var(--md-sys-color-on-primary-container)] cursor-pointer"
                >
                  {p.name}
                </button>
              ))}
              <button
                onClick={() => {
                  void createPlaylist(menu.track.title, "", [menu.track.id]);
                  onClose();
                }}
                className="h-8 px-3 rounded-full text-left font-semibold text-[var(--md-sys-color-primary)] hover:bg-[var(--md-sys-color-primary)]/10 cursor-pointer"
              >
                + New playlist with song
              </button>
            </div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
};
