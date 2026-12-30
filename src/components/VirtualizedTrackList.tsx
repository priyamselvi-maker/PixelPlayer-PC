import React, { useEffect, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { Track } from "../lib/types";
import { usePlayerStore } from "../store/usePlayerStore";
import { formatAudioChip, formatTime } from "../lib/utils";
import { Artwork } from "./Artwork";
import { Icon } from "./Icon";
import { TrackContextMenu, type TrackContextMenuState } from "./TrackContextMenu";

const listScrollOffsets = new Map<string, number>();

interface VirtualizedTrackListProps {
  tracks: Track[];
  queueIds?: number[];
  onRemoveAt?: (index: number) => void;
  emptyText?: string;
  scrollKey?: string;
}

export const VirtualizedTrackList: React.FC<VirtualizedTrackListProps> = ({
  tracks,
  queueIds,
  onRemoveAt,
  emptyText = "No tracks found.",
  scrollKey,
}) => {
  const parentRef = useRef<HTMLDivElement>(null);
  const {
    playback,
    playTrack,
    toggleFavorite,
    playNextInQueue,
    addToQueue,
    playlists,
    addSongsToPlaylist,
    createPlaylist,
    setEditingTrackId,
    setCoverPickerTrackId,
    prefs,
  } = usePlayerStore();

  const [menuTrackId, setMenuTrackId] = useState<number | null>(null);
  const [ctxMenu, setCtxMenu] = useState<TrackContextMenuState | null>(null);
  const effectiveQueue = queueIds ?? tracks.map((t) => t.id);

  useEffect(() => {
    if (!scrollKey || !parentRef.current) return;
    const saved = listScrollOffsets.get(scrollKey) ?? 0;
    if (saved > 0) parentRef.current.scrollTop = saved;
  }, [scrollKey]);

  const rowVirtualizer = useVirtualizer({
    count: tracks.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 62,
    overscan: 8,
  });

  if (tracks.length === 0) {
    return (
      <div className="h-52 flex flex-col items-center justify-center rounded-[var(--radius-seg-group)] bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface-variant)] m3-surface-transition">
        <Icon name="rounded_music_off" className="w-9 h-9 mb-2 opacity-60" />
        <p className="text-[14px]">{emptyText}</p>
      </div>
    );
  }

  return (
    <>
    <div
      ref={parentRef}
      onScroll={(e) => {
        if (scrollKey) listScrollOffsets.set(scrollKey, e.currentTarget.scrollTop);
      }}
      className="h-full overflow-y-auto no-scrollbar pr-1 pb-32"
    >
      <div
        className="relative w-full"
        style={{ height: `${rowVirtualizer.getTotalSize()}px` }}
      >
        {rowVirtualizer.getVirtualItems().map((vItem) => {
          const t = tracks[vItem.index];
          const idx = vItem.index;
          const isCurrent = playback.trackId === t.id;
          const isFirst = idx === 0;
          const isLast = idx === tracks.length - 1;
          const chip = formatAudioChip(t);

          const radiusStyle: React.CSSProperties =
            tracks.length === 1
              ? { borderRadius: "var(--radius-seg-group)" }
              : isFirst
                ? {
                    borderTopLeftRadius: "var(--radius-seg-group)",
                    borderTopRightRadius: "var(--radius-seg-group)",
                    borderBottomLeftRadius: "var(--radius-seg-row)",
                    borderBottomRightRadius: "var(--radius-seg-row)",
                  }
                : isLast
                  ? {
                      borderTopLeftRadius: "var(--radius-seg-row)",
                      borderTopRightRadius: "var(--radius-seg-row)",
                      borderBottomLeftRadius: "var(--radius-seg-group)",
                      borderBottomRightRadius: "var(--radius-seg-group)",
                    }
                  : { borderRadius: "var(--radius-seg-row)" };

          return (
            <div
              key={`${t.id}-${idx}`}
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                width: "100%",
                height: `${vItem.size - 2}px`,
                transform: `translateY(${vItem.start}px)`,
                ...radiusStyle,
              }}
              onClick={() => {
                setMenuTrackId(null);
                void playTrack(t.id, effectiveQueue);
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                setCtxMenu({ track: t, x: e.clientX, y: e.clientY, queueIds: effectiveQueue });
              }}
              className={`flex items-center gap-3 px-4 cursor-pointer transition-colors group m3-surface-transition ${
                menuTrackId === t.id ? "z-30" : "z-0"
              } ${
                isCurrent
                  ? "bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]"
                  : "bg-[var(--md-sys-color-surface-container-low)] hover:bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface)]"
              }`}
            >
              <div className="relative shrink-0">
                <Artwork artHash={t.artHash} artVersion={t.artVersion} className="w-10 h-10 rounded-[var(--radius-md)]" />
                <div
                  className={`absolute inset-0 rounded-[var(--radius-md)] bg-black/45 flex items-center justify-center text-white transition-opacity ${
                    isCurrent ? "opacity-100" : "opacity-0 group-hover:opacity-100"
                  }`}
                >
                  <Icon
                    name={isCurrent && playback.isPlaying ? "rounded_pause_filled" : "rounded_play_arrow_filled"}
                    className="w-5 h-5"
                  />
                </div>
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-[14px] font-semibold truncate leading-tight">{t.title}</span>
                  {t.isExplicit && (
                    <span className="inline-flex items-center justify-center w-3.5 h-3.5 rounded-[4px] bg-[var(--md-sys-color-on-surface-variant)]/25 text-[9px] font-bold shrink-0">
                      E
                    </span>
                  )}
                </div>
                <div className="text-[12px] opacity-70 truncate mt-0.5 leading-tight">{t.artist}</div>
              </div>

              {prefs.showRowBitrateBadges && chip && (
                <span className="hidden lg:inline-flex px-2.5 py-0.5 rounded-full text-[10px] font-medium bg-[var(--md-sys-color-surface-container-highest)]/80 text-[var(--md-sys-color-on-surface-variant)] shrink-0">
                  {chip}
                </span>
              )}

              {/* Hover quick actions */}
              <div
                className="flex items-center gap-0.5 shrink-0"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  onClick={() => setEditingTrackId(t.id)}
                  title="Edit tags & cover art"
                  className="w-7 h-7 rounded-full hidden group-hover:flex items-center justify-center hover:bg-black/15 cursor-pointer"
                >
                  <Icon name="rounded_edit" className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => playNextInQueue(t.id)}
                  title="Play next"
                  className="w-7 h-7 rounded-full hidden group-hover:flex items-center justify-center hover:bg-black/15 cursor-pointer"
                >
                  <Icon name="rounded_playlist_play" className="w-4 h-4" />
                </button>
                <button
                  onClick={() => addToQueue(t.id)}
                  title="Add to queue"
                  className="w-7 h-7 rounded-full hidden group-hover:flex items-center justify-center hover:bg-black/15 cursor-pointer"
                >
                  <Icon name="rounded_queue_music" className="w-4 h-4" />
                </button>

                {/* Add to playlist popover */}
                <div className="relative">
                  <button
                    onClick={() => setMenuTrackId(menuTrackId === t.id ? null : t.id)}
                    title="Add to playlist"
                    className={`w-7 h-7 rounded-full items-center justify-center hover:bg-black/15 cursor-pointer ${
                      menuTrackId === t.id ? "flex" : "hidden group-hover:flex"
                    }`}
                  >
                    <Icon name="rounded_playlist_add" className="w-4 h-4" />
                  </button>
                  {menuTrackId === t.id && (
                    <div className="absolute right-0 top-8 w-48 rounded-[16px] p-1.5 bg-[var(--md-sys-color-surface-container-highest)] border border-[var(--md-sys-color-outline-variant)]/40 shadow-2xl z-50">
                      <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--md-sys-color-on-surface-variant)]">
                        Add to Playlist
                      </div>
                      {playlists.map((p) => (
                        <button
                          key={p.id}
                          onClick={() => {
                            void addSongsToPlaylist(p.id, [t.id]);
                            setMenuTrackId(null);
                          }}
                          className="w-full text-left px-2.5 py-1.5 rounded-lg text-[12px] text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-primary-container)] hover:text-[var(--md-sys-color-on-primary-container)] truncate cursor-pointer"
                        >
                          {p.name}
                        </button>
                      ))}
                      <button
                        onClick={() => {
                          void createPlaylist(t.title, "", [t.id]);
                          setMenuTrackId(null);
                        }}
                        className="w-full text-left px-2.5 py-1.5 rounded-lg text-[12px] font-semibold text-[var(--md-sys-color-primary)] hover:bg-[var(--md-sys-color-primary)]/10 cursor-pointer"
                      >
                        + New playlist with song
                      </button>
                    </div>
                  )}
                </div>

                {onRemoveAt && (
                  <button
                    onClick={() => onRemoveAt(idx)}
                    title="Remove from playlist"
                    className="w-7 h-7 rounded-full hidden group-hover:flex items-center justify-center hover:bg-[var(--md-sys-color-error-container)]/50 hover:text-[var(--md-sys-color-error)] cursor-pointer"
                  >
                    <Icon name="rounded_close" className="w-4 h-4" />
                  </button>
                )}

                <button
                  onClick={() => void toggleFavorite(t.id)}
                  className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                    t.isFavorite
                      ? isCurrent
                        ? "text-[var(--md-sys-color-on-primary-container)]"
                        : "text-[var(--md-sys-color-primary)]"
                      : "opacity-0 group-hover:opacity-80 hover:opacity-100"
                  }`}
                  aria-label="Favorite"
                >
                  <Icon
                    name={t.isFavorite ? "round_favorite" : "round_favorite_border"}
                    className="w-[17px] h-[17px]"
                  />
                </button>
              </div>

              <div className="w-11 text-right text-[12px] tabular-nums opacity-75 shrink-0">
                {formatTime(t.durationMs)}
              </div>
            </div>
          );
        })}
      </div>
    </div>
    <TrackContextMenu
      menu={ctxMenu}
      onClose={() => setCtxMenu(null)}
      onFetchCover={(trackId) => setCoverPickerTrackId(trackId)}
    />
    </>
  );
};
