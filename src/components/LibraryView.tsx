import React, { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { open } from "@tauri-apps/plugin-dialog";
import { usePlayerStore } from "../store/usePlayerStore";
import type { LibraryTab } from "../lib/types";
import { getGenreColors, getGenreTypeStyle } from "../lib/genreColors";
import { getBaseName, getParentDir } from "../lib/utils";
import { Artwork } from "./Artwork";
import { Icon } from "./Icon";
import { VirtualizedTrackList } from "./VirtualizedTrackList";
import { BulkTagEditorModal } from "./BulkTagEditorModal";
import { LibraryToolsModal, type LibraryToolModal } from "./LibraryToolsModal";
import { M3EMenuSelect } from "./m3e/M3EMenuSelect";

const TABS: { id: LibraryTab; label: string }[] = [
  { id: "songs", label: "Songs" },
  { id: "albums", label: "Albums" },
  { id: "artists", label: "Artists" },
  { id: "genres", label: "Genres" },
  { id: "playlists", label: "Playlists" },
  { id: "folders", label: "Folders" },
  { id: "favorites", label: "Favorites" },
];

export const LibraryView: React.FC = () => {
  const {
    tracks,
    folders,
    playlists,
    libraryTab,
    setLibraryTab,
    detailView,
    setDetailView,
    searchQuery,
    themeMode,
    playTrack,
    setActivePlaylistContext,
    rescanLibrary,
    addFolderAndScan,
    removeFolderAndScan,
    setFolderEnabled,
    createPlaylist,
    renamePlaylist,
    deletePlaylist,
    getPlaylistSongIds,
    replacePlaylistSongs,
    isScanning,
    playbackError,
    prefs,
    updatePrefs,
    toggleTracksHidden,
    addToQueue,
    showToast,
  } = usePlayerStore();

  const isDark = themeMode !== "light";
  const [newPlName, setNewPlName] = useState("");
  const [creatingPl, setCreatingPl] = useState(false);
  const [renamingPl, setRenamingPl] = useState(false);
  const [renameText, setRenameText] = useState("");
  const [activePlaylistIds, setActivePlaylistIds] = useState<number[]>([]);
  const [selectedFolder, setSelectedFolder] = useState<string | null>(null);
  const [toolModal, setToolModal] = useState<LibraryToolModal>(null);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [bulkEditOpen, setBulkEditOpen] = useState(false);

  useEffect(() => {
    if (detailView?.kind === "playlist") {
      void getPlaylistSongIds(detailView.playlistId).then(setActivePlaylistIds).catch(() => setActivePlaylistIds([]));
    }
  }, [detailView, playlists, getPlaylistSongIds]);

  const filteredTracks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const base = !q
      ? tracks
      : tracks.filter(
          (t) =>
            t.title.toLowerCase().includes(q) ||
            t.artist.toLowerCase().includes(q) ||
            t.album.toLowerCase().includes(q) ||
            t.genre.toLowerCase().includes(q),
        );
    const dir = prefs.songsSortAsc ? 1 : -1;
    return [...base].sort((a, b) => {
      switch (prefs.songsSort) {
        case "title":
          return a.title.localeCompare(b.title) * dir;
        case "album":
          return a.album.localeCompare(b.album) * dir;
        case "recent":
          return (b.dateAdded - a.dateAdded) * dir;
        case "plays":
          return (b.playCount - a.playCount) * dir;
        case "duration":
          return (a.durationMs - b.durationMs) * dir;
        default:
          return a.artist.localeCompare(b.artist) * dir;
      }
    });
  }, [tracks, searchQuery, prefs.songsSort, prefs.songsSortAsc]);

  const albums = useMemo(() => {
    const map = new Map<string, { album: string; artist: string; year: number | null; artHash: string | null; tracks: typeof tracks }>();
    for (const t of filteredTracks) {
      const artist = prefs.groupByAlbumArtist ? (t.albumArtist || t.artist) : t.artist;
      const key = prefs.groupLocalAlbumsByTitle ? t.album.toLowerCase() : `${t.album}::${artist}`;
      const existing = map.get(key);
      if (existing) existing.tracks.push(t);
      else map.set(key, { album: t.album, artist, year: t.year, artHash: t.artHash, tracks: [t] });
    }
    return Array.from(map.values())
      .filter((a) => a.tracks.length >= prefs.minTracksPerAlbum)
      .sort((a, b) => a.album.localeCompare(b.album));
  }, [filteredTracks, prefs.groupByAlbumArtist, prefs.groupLocalAlbumsByTitle, prefs.minTracksPerAlbum]);

  const artists = useMemo(() => {
    const delims = prefs.artistDelimiters
      .split(/\s+/)
      .map((d) => d.trim())
      .filter((d) => d.length > 0 && d !== "feat.");
    const map = new Map<string, { artist: string; artHash: string | null; tracks: typeof tracks; albumSet: Set<string> }>();
    for (const t of filteredTracks) {
      let names = [t.artist];
      if (delims.length > 0) {
        for (const d of delims) {
          names = names.flatMap((n) => n.split(d));
        }
      }
      const uniqueNames = Array.from(new Set(names.map((n) => n.trim()).filter(Boolean)));
      for (const name of uniqueNames) {
        const existing = map.get(name);
        if (existing) {
          existing.tracks.push(t);
          existing.albumSet.add(t.album);
          if (!existing.artHash && t.artHash) existing.artHash = t.artHash;
        } else {
          map.set(name, { artist: name, artHash: t.artHash, tracks: [t], albumSet: new Set([t.album]) });
        }
      }
    }
    return Array.from(map.values())
      .filter((a) => a.tracks.length >= prefs.minTracksPerArtist)
      .sort((a, b) => a.artist.localeCompare(b.artist));
  }, [filteredTracks, prefs.artistDelimiters, prefs.minTracksPerArtist]);

  const genres = useMemo(() => {
    const map = new Map<string, { genre: string; tracks: typeof tracks }>();
    for (const t of filteredTracks) {
      const g = t.genre.trim() || "Unknown";
      const existing = map.get(g);
      if (existing) existing.tracks.push(t);
      else map.set(g, { genre: g, tracks: [t] });
    }
    return Array.from(map.values()).sort((a, b) => b.tracks.length - a.tracks.length);
  }, [filteredTracks]);

  const favorites = useMemo(() => filteredTracks.filter((t) => t.isFavorite), [filteredTracks]);

  const folderGroups = useMemo(() => {
    const map = new Map<string, typeof tracks>();
    for (const t of filteredTracks) {
      const dir = getParentDir(t.path);
      const list = map.get(dir);
      if (list) list.push(t);
      else map.set(dir, [t]);
    }
    return Array.from(map.entries())
      .map(([dir, list]) => ({ dir, name: getBaseName(dir), tracks: list }))
      .sort((a, b) => a.dir.localeCompare(b.dir));
  }, [filteredTracks]);

  const handlePickFolder = async (mode: "include" | "exclude") => {
    const selected = await open({
      directory: true,
      multiple: false,
      title: mode === "include" ? "Add Music Folder" : "Exclude Subfolder",
    });
    if (typeof selected === "string" && selected.length > 0) {
      await addFolderAndScan(selected, mode);
    }
  };

  const handleCreatePlaylist = async () => {
    const name = newPlName.trim();
    if (!name) return;
    await createPlaylist(name);
    setNewPlName("");
    setCreatingPl(false);
  };

  // ---- Detail View Renderer ----
  if (detailView) {
    let heading = "";
    let subheading = "";
    let cover: string | null = null;
    let detailTracks: typeof tracks = [];
    let isPlaylist = false;
    let playlistId: number | null = null;

    if (detailView.kind === "album") {
      heading = detailView.album;
      detailTracks = tracks
        .filter((t) => t.album === detailView.album && (t.albumArtist || t.artist) === detailView.artist)
        .sort((a, b) => (a.discNo ?? 1) - (b.discNo ?? 1) || (a.trackNo ?? 999) - (b.trackNo ?? 999));
      subheading = `${detailView.artist} · ${detailTracks.length} tracks`;
      cover = detailTracks.find((t) => t.artHash)?.artHash ?? null;
    } else if (detailView.kind === "artist") {
      heading = detailView.artist;
      detailTracks = tracks.filter((t) => t.artist === detailView.artist);
      subheading = `${detailTracks.length} tracks`;
      cover = detailTracks.find((t) => t.artHash)?.artHash ?? null;
    } else if (detailView.kind === "genre") {
      heading = detailView.genre;
      detailTracks = tracks.filter((t) => (t.genre.trim() || "Unknown") === detailView.genre);
      subheading = `${detailTracks.length} tracks`;
      cover = detailTracks.find((t) => t.artHash)?.artHash ?? null;
    } else if (detailView.kind === "playlist") {
      const pl = playlists.find((p) => p.id === detailView.playlistId);
      isPlaylist = true;
      playlistId = detailView.playlistId;
      heading = pl?.name ?? "Playlist";
      const map = new Map(tracks.map((t) => [t.id, t]));
      detailTracks = activePlaylistIds.map((id) => map.get(id)).filter((x): x is (typeof tracks)[number] => Boolean(x));
      subheading = `${detailTracks.length} tracks${pl?.description ? ` · ${pl.description}` : ""}`;
      cover = pl?.coverArtHash ?? detailTracks.find((t) => t.artHash)?.artHash ?? null;
    }

    const playAll = () => {
      setActivePlaylistContext(isPlaylist && playlistId != null ? playlistId : null);
      if (detailTracks.length > 0) void playTrack(detailTracks[0].id, detailTracks.map((t) => t.id));
    };

    const removePlaylistAt = isPlaylist && playlistId != null
      ? (idx: number) => {
          const nextIds = detailTracks.filter((_, i) => i !== idx).map((t) => t.id);
          setActivePlaylistIds(nextIds);
          void replacePlaylistSongs(playlistId!, nextIds);
        }
      : undefined;

    return (
      <div className="h-full flex flex-col px-7 pt-5 pb-2 overflow-hidden">
        <button
          onClick={() => {
            setDetailView(null);
            setRenamingPl(false);
          }}
          className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)] mb-4 w-fit cursor-pointer"
        >
          <Icon name="rounded_arrow_back" className="w-4 h-4" />
          Back to {libraryTab}
        </button>

        <div className="flex items-end gap-5 mb-5 shrink-0">
          <Artwork
            artHash={cover}
            className="w-28 h-28 rounded-[var(--radius-lg)] shadow-lg"
            iconClassName="w-12 h-12"
          />
          <div className="min-w-0 flex-1">
            {renamingPl && playlistId != null ? (
              <div className="flex items-center gap-2 mb-1">
                <input
                  type="text"
                  value={renameText}
                  onChange={(e) => setRenameText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && renameText.trim()) {
                      void renamePlaylist(playlistId!, renameText.trim());
                      setRenamingPl(false);
                    }
                  }}
                  autoFocus
                  className="h-9 px-3 rounded-full bg-[var(--md-sys-color-surface-container-highest)] text-[var(--md-sys-color-on-surface)] text-[15px] outline-none"
                />
                <button
                  onClick={() => {
                    if (renameText.trim()) void renamePlaylist(playlistId!, renameText.trim());
                    setRenamingPl(false);
                  }}
                  className="h-9 px-4 rounded-full text-[13px] font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] cursor-pointer"
                >
                  Save
                </button>
              </div>
            ) : (
              <h1 className="font-display-expressive text-[32px] text-[var(--md-sys-color-on-surface)] truncate">
                {heading}
              </h1>
            )}
            <p className="text-[13px] text-[var(--md-sys-color-on-surface-variant)] mt-1">{subheading}</p>
            <div className="flex items-center gap-2 mt-3">
              <button
                onClick={playAll}
                disabled={detailTracks.length === 0}
                className="h-9 px-5 rounded-full inline-flex items-center gap-1.5 text-[13px] font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] hover:brightness-110 disabled:opacity-50 cursor-pointer"
              >
                <Icon name="rounded_play_arrow_filled" className="w-4 h-4" />
                Play All
              </button>
              {isPlaylist && playlistId != null && (
                <>
                  <button
                    onClick={() => {
                      setRenameText(heading);
                      setRenamingPl(true);
                    }}
                    className="h-9 px-4 rounded-full text-[12px] font-medium bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface)] cursor-pointer"
                  >
                    Rename
                  </button>
                  <button
                    onClick={() => void deletePlaylist(playlistId!)}
                    className="h-9 px-4 rounded-full text-[12px] font-medium bg-[var(--md-sys-color-error-container)]/40 text-[var(--md-sys-color-error)] cursor-pointer"
                  >
                    Delete
                  </button>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex-1 min-h-0">
          <VirtualizedTrackList
            tracks={detailTracks}
            onRemoveAt={removePlaylistAt}
            emptyText="No tracks here yet."
          />
        </div>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col px-7 pt-6 pb-2 overflow-hidden">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 mb-4 shrink-0">
        <div>
          <h1 className="font-display-expressive text-[36px] text-[var(--md-sys-color-on-surface)]">
            Library
          </h1>
          <p className="text-[12px] text-[var(--md-sys-color-on-surface-variant)] mt-0.5">
            {filteredTracks.length} songs · {albums.length} albums · {artists.length} artists
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <M3EMenuSelect
            value={prefs.songsSort}
            onChange={(v) => updatePrefs({ songsSort: v as typeof prefs.songsSort })}
            className="w-40"
            options={[
              { value: "artist", label: "Sort: Artist" },
              { value: "title", label: "Sort: Title" },
              { value: "album", label: "Sort: Album" },
              { value: "recent", label: "Sort: Recent" },
              { value: "plays", label: "Sort: Plays" },
              { value: "duration", label: "Sort: Duration" },
            ]}
          />
          <button
            onClick={() => {
              setSelectMode((v) => !v);
              setSelectedIds([]);
            }}
            className={`h-9 px-3.5 rounded-full text-[12px] font-medium cursor-pointer transition-colors ${
              selectMode
                ? "bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]"
                : "bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface)]"
            }`}
          >
            {selectMode ? `Done (${selectedIds.length})` : "Select"}
          </button>
          <button onClick={() => setToolModal("duplicates")} className="h-9 px-3 rounded-full text-[12px] bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-surface-container-highest)] cursor-pointer" title="Find duplicate songs">Dupes</button>
          <button onClick={() => setToolModal("hidden")} className="h-9 px-3 rounded-full text-[12px] bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-surface-container-highest)] cursor-pointer" title="Hidden songs">Hidden</button>
          <button onClick={() => setToolModal("merge")} className="h-9 px-3 rounded-full text-[12px] bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-surface-container-highest)] cursor-pointer" title="Merge playlists">Merge</button>
          <button onClick={() => setToolModal("cue")} className="h-9 px-3 rounded-full text-[12px] bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-surface-container-highest)] cursor-pointer" title="CUE sheets">CUE</button>
          <button
            onClick={() => void rescanLibrary()}
            disabled={isScanning}
            className="h-9 px-4 rounded-full inline-flex items-center gap-2 text-[12px] font-medium bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container-highest)] cursor-pointer disabled:opacity-50 m3-surface-transition"
          >
            <Icon name="outline_restart_alt" className="w-4 h-4" />
            {isScanning ? "Scanning…" : "Rescan"}
          </button>
          <button
            onClick={() => void handlePickFolder("include")}
            disabled={isScanning}
            className="h-9 px-4 rounded-full inline-flex items-center gap-2 text-[12px] font-semibold bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] hover:brightness-110 cursor-pointer disabled:opacity-50 m3-surface-transition"
          >
            <Icon name="rounded_create_new_folder" className="w-4 h-4" />
            Add Folder
          </button>
        </div>
      </div>

      {/* 7 Segmented Expressive Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 mb-4 shrink-0">
        {TABS.map((tab) => {
          const active = libraryTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setLibraryTab(tab.id)}
              className={`relative px-4 h-9 rounded-full text-[13px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                active
                  ? "text-[var(--md-sys-color-on-primary)] font-semibold"
                  : "bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]"
              }`}
            >
              {active && (
                <motion.div
                  layoutId="lib-tab-pill"
                  transition={{ type: "spring", stiffness: 460, damping: 34 }}
                  className="absolute inset-0 rounded-full bg-[var(--md-sys-color-primary)] m3-surface-transition"
                />
              )}
              <span className="relative z-10">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {playbackError && (
        <div className="mb-3 px-4 py-2 rounded-2xl text-[12px] bg-[var(--md-sys-color-error-container)]/40 text-[var(--md-sys-color-error)] shrink-0">
          {playbackError}
        </div>
      )}

      {/* Multi-select batch action strip */}
      {selectMode && (
        <div className="mb-3 px-4 py-2 rounded-2xl bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)] flex flex-wrap items-center justify-between gap-2 text-[12px] shrink-0">
          <div className="flex items-center gap-2">
            <span className="font-semibold">{selectedIds.length} selected</span>
            <button onClick={() => setSelectedIds(filteredTracks.map((t) => t.id))} className="underline cursor-pointer">Select All</button>
            <button onClick={() => setSelectedIds([])} className="underline opacity-75 cursor-pointer">Clear</button>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              disabled={selectedIds.length === 0}
              onClick={() => {
                selectedIds.forEach((id) => addToQueue(id));
                showToast(`Queued ${selectedIds.length} tracks`);
              }}
              className="h-7 px-3 rounded-full bg-[var(--md-sys-color-surface-container-highest)] disabled:opacity-45 cursor-pointer"
            >
              Add to Queue
            </button>
            <button
              disabled={selectedIds.length === 0}
              onClick={() => setBulkEditOpen(true)}
              className="h-7 px-3 rounded-full bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] font-semibold disabled:opacity-45 cursor-pointer"
            >
              Batch Edit Tags
            </button>
            <button
              disabled={selectedIds.length === 0}
              onClick={async () => {
                await toggleTracksHidden(selectedIds, true);
                setSelectedIds([]);
              }}
              className="h-7 px-3 rounded-full bg-[var(--md-sys-color-error-container)]/50 text-[var(--md-sys-color-error)] disabled:opacity-45 cursor-pointer"
            >
              Hide
            </button>
          </div>
        </div>
      )}

      {/* Active Tab Content */}
      <div className="flex-1 min-h-0 overflow-hidden">
        {isScanning && tracks.length === 0 ? (
          <div className="flex flex-col gap-2.5 pt-2">
            {[0, 1, 2, 3, 4, 5].map((k) => (
              <div key={k} className="h-14 rounded-2xl bg-[var(--md-sys-color-surface-container)] animate-pulse" />
            ))}
          </div>
        ) : libraryTab === "songs" && selectMode ? (
          <div className="h-full overflow-y-auto pb-28 flex flex-col gap-1 pr-1">
            {filteredTracks.map((t) => {
              const checked = selectedIds.includes(t.id);
              return (
                <button
                  key={t.id}
                  onClick={() =>
                    setSelectedIds((prev) =>
                      checked ? prev.filter((id) => id !== t.id) : [...prev, t.id],
                    )
                  }
                  className={`flex items-center gap-3 p-2 rounded-2xl text-left cursor-pointer transition-colors ${
                    checked ? "bg-[var(--md-sys-color-primary-container)]/65" : "hover:bg-[var(--md-sys-color-surface-container)]"
                  }`}
                >
                  <span
                    className={`w-5 h-5 ml-1 rounded-full flex items-center justify-center shrink-0 border-2 transition-colors ${
                      checked
                        ? "bg-[var(--md-sys-color-primary)] border-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]"
                        : "border-[var(--md-sys-color-outline)]"
                    }`}
                  >
                    {checked && <Icon name="rounded_check" className="w-3.5 h-3.5" />}
                  </span>
                  <Artwork artHash={t.artHash} className="w-10 h-10 rounded-xl" />
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-semibold truncate">{t.title}</div>
                    <div className="text-[11px] opacity-70 truncate">{t.artist} · {t.album}</div>
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          libraryTab === "songs" && <VirtualizedTrackList tracks={filteredTracks} scrollKey="lib:songs" />
        )}

        <LibraryToolsModal mode={toolModal} onClose={() => setToolModal(null)} />
        <BulkTagEditorModal
          open={bulkEditOpen}
          trackIds={selectedIds}
          onClose={() => setBulkEditOpen(false)}
          onDone={() => {
            setSelectedIds([]);
            setSelectMode(false);
          }}
        />

        {libraryTab === "favorites" && (
          <VirtualizedTrackList
            tracks={favorites}
            scrollKey="lib:favorites"
            emptyText="No favorites yet. Click the heart icon on any track."
          />
        )}

        {libraryTab === "albums" && (
          <div className="h-full overflow-y-auto pr-1 pb-6 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4 content-start">
            {albums.map((alb) => (
              <button
                key={`${alb.album}::${alb.artist}`}
                onClick={() => setDetailView({ kind: "album", album: alb.album, artist: alb.artist })}
                className="flex flex-col text-left group cursor-pointer"
              >
                <div className="w-full aspect-square rounded-[var(--radius-lg)] overflow-hidden mb-2 bg-[var(--md-sys-color-surface-container)] shadow-sm">
                  <Artwork
                    artHash={alb.artHash}
                    className="w-full h-full rounded-[var(--radius-lg)] group-hover:scale-[1.04] transition-transform duration-300"
                    iconClassName="w-12 h-12"
                  />
                </div>
                <div className="text-[13px] font-semibold truncate text-[var(--md-sys-color-on-surface)]">
                  {alb.album}
                </div>
                <div className="text-[11px] truncate text-[var(--md-sys-color-on-surface-variant)]">
                  {alb.artist}
                  {alb.year ? ` · ${alb.year}` : ""}
                </div>
              </button>
            ))}
          </div>
        )}

        {libraryTab === "artists" && (
          <div className="h-full overflow-y-auto pr-1 pb-6 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4 content-start">
            {artists.map((a) => (
              <button
                key={a.artist}
                onClick={() => setDetailView({ kind: "artist", artist: a.artist })}
                className="flex flex-col items-center text-center group cursor-pointer p-3 rounded-[var(--radius-lg)] hover:bg-[var(--md-sys-color-surface-container)] transition-colors"
              >
                <Artwork
                  artHash={a.artHash}
                  className="w-24 h-24 rounded-full mb-2.5 shadow-sm group-hover:scale-[1.04] transition-transform"
                  iconClassName="w-10 h-10"
                />
                <div className="text-[13px] font-semibold truncate w-full text-[var(--md-sys-color-on-surface)]">
                  {a.artist}
                </div>
                <div className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                  {a.albumSet.size} {a.albumSet.size === 1 ? "album" : "albums"} · {a.tracks.length} tracks
                </div>
              </button>
            ))}
          </div>
        )}

        {libraryTab === "genres" && (
          <div className="h-full overflow-y-auto pr-1 pb-6 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-3 content-start">
            {genres.map((g) => {
              const colors = getGenreColors(g.genre, isDark);
              const typeStyle = getGenreTypeStyle(g.genre);
              return (
                <button
                  key={g.genre}
                  onClick={() => setDetailView({ kind: "genre", genre: g.genre })}
                  style={{ backgroundColor: colors.container, color: colors.onContainer }}
                  className="relative h-28 rounded-[var(--radius-lg)] p-4 flex flex-col justify-between text-left overflow-hidden cursor-pointer hover:brightness-110 active:scale-[0.98] transition-all group"
                >
                  <span
                    className="font-genre leading-[0.92] line-clamp-2 z-10"
                    style={{
                      fontVariationSettings: typeStyle.fontVariationSettings,
                      fontSize: typeStyle.fontSize,
                    }}
                  >
                    {g.genre}
                  </span>
                  <span className="text-[11px] font-semibold opacity-80 z-10">
                    {g.tracks.length} {g.tracks.length === 1 ? "track" : "tracks"}
                  </span>
                  <Icon
                    name="rounded_music_note"
                    className="w-16 h-16 absolute -right-2 -bottom-2 opacity-15 group-hover:scale-110 group-hover:-rotate-6 transition-transform"
                  />
                </button>
              );
            })}
          </div>
        )}

        {libraryTab === "playlists" && (
          <div className="h-full overflow-y-auto pr-1 pb-6">
            <div className="flex items-center gap-2 mb-4">
              {creatingPl ? (
                <>
                  <input
                    type="text"
                    value={newPlName}
                    onChange={(e) => setNewPlName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void handleCreatePlaylist();
                    }}
                    placeholder="New playlist name…"
                    autoFocus
                    className="h-9 px-4 rounded-full bg-[var(--md-sys-color-surface-container-highest)] text-[13px] text-[var(--md-sys-color-on-surface)] outline-none focus:ring-2 focus:ring-[var(--md-sys-color-primary)]/50"
                  />
                  <button
                    onClick={() => void handleCreatePlaylist()}
                    className="h-9 px-4 rounded-full text-[13px] font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] cursor-pointer"
                  >
                    Create
                  </button>
                  <button
                    onClick={() => setCreatingPl(false)}
                    className="h-9 px-3 rounded-full text-[12px] text-[var(--md-sys-color-on-surface-variant)] cursor-pointer"
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <button
                  onClick={() => setCreatingPl(true)}
                  className="h-9 px-4 rounded-full inline-flex items-center gap-2 text-[13px] font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] hover:brightness-110 cursor-pointer"
                >
                  <Icon name="rounded_playlist_add" className="w-4 h-4" />
                  New Playlist
                </button>
              )}
            </div>

            {playlists.length === 0 ? (
              <div className="h-44 flex flex-col items-center justify-center rounded-[var(--radius-seg-group)] bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface-variant)]">
                <Icon name="rounded_playlist_play" className="w-9 h-9 mb-2 opacity-60" />
                <p className="text-[13px]">No playlists yet. Create one or save your Queue!</p>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
                {playlists.map((pl) => (
                  <button
                    key={pl.id}
                    onClick={() => setDetailView({ kind: "playlist", playlistId: pl.id })}
                    className="flex flex-col text-left group cursor-pointer"
                  >
                    <div className="w-full aspect-square rounded-[var(--radius-lg)] overflow-hidden mb-2 bg-[var(--md-sys-color-surface-container)] shadow-sm">
                      <Artwork
                        artHash={pl.coverArtHash}
                        className="w-full h-full rounded-[var(--radius-lg)] group-hover:scale-[1.04] transition-transform"
                        iconClassName="w-12 h-12"
                      />
                    </div>
                    <div className="text-[13px] font-semibold truncate text-[var(--md-sys-color-on-surface)]">
                      {pl.name}
                    </div>
                    <div className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                      {pl.songCount} {pl.songCount === 1 ? "track" : "tracks"}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {libraryTab === "folders" && (
          <div className="h-full flex flex-col min-h-0 overflow-hidden gap-4">
            <div className="shrink-0 flex flex-wrap items-center gap-2">
              <button
                onClick={() => void handlePickFolder("include")}
                className="h-8 px-3.5 rounded-full text-[12px] font-semibold inline-flex items-center gap-1.5 bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] cursor-pointer"
              >
                <Icon name="rounded_create_new_folder" className="w-4 h-4" />
                Include Folder
              </button>
              <button
                onClick={() => void handlePickFolder("exclude")}
                className="h-8 px-3.5 rounded-full text-[12px] font-medium inline-flex items-center gap-1.5 bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface)] cursor-pointer"
              >
                <Icon name="rounded_folder" className="w-4 h-4" />
                Exclude Subfolder
              </button>
            </div>

            <div className="shrink-0 flex flex-col gap-[2px] max-h-40 overflow-y-auto">
              {folders.map((f, i) => (
                <div
                  key={f.path}
                  className={`px-3.5 py-2 flex items-center justify-between gap-3 bg-[var(--md-sys-color-surface-container-low)] ${
                    i === 0 ? "rounded-t-[var(--radius-seg-group)] rounded-b-[var(--radius-seg-row)]" : "rounded-[var(--radius-seg-row)]"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase ${
                        f.mode === "exclude"
                          ? "bg-[var(--md-sys-color-error-container)]/50 text-[var(--md-sys-color-error)]"
                          : "bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)]"
                      }`}
                    >
                      {f.mode}
                    </span>
                    <span className="text-[12px] truncate text-[var(--md-sys-color-on-surface)]">
                      {f.path}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      onClick={() => void setFolderEnabled(f.path, !f.enabled)}
                      className="text-[11px] px-2.5 py-1 rounded-full bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)] cursor-pointer"
                    >
                      {f.enabled ? "Enabled" : "Paused"}
                    </button>
                    <button
                      onClick={() => void removeFolderAndScan(f.path)}
                      className="w-7 h-7 rounded-full flex items-center justify-center hover:text-[var(--md-sys-color-error)] cursor-pointer"
                    >
                      <Icon name="rounded_delete" className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex-1 flex gap-3 min-h-0 overflow-hidden">
              <div className="w-60 shrink-0 overflow-y-auto flex flex-col gap-1 pr-1">
                {folderGroups.map((g) => {
                  const active = (selectedFolder ?? folderGroups[0]?.dir) === g.dir;
                  return (
                    <button
                      key={g.dir}
                      onClick={() => setSelectedFolder(g.dir)}
                      className={`px-3 py-2 rounded-[var(--radius-md)] text-left flex items-center gap-2 cursor-pointer transition-colors ${
                        active
                          ? "bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)]"
                          : "bg-[var(--md-sys-color-surface-container-low)] hover:bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface)]"
                      }`}
                    >
                      <Icon name="rounded_folder_open" className="w-4 h-4 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-[12px] font-semibold truncate">{g.name}</div>
                        <div className="text-[10px] opacity-70">{g.tracks.length} tracks</div>
                      </div>
                    </button>
                  );
                })}
              </div>
              <div className="flex-1 min-w-0 min-h-0">
                <VirtualizedTrackList
                  tracks={
                    folderGroups.find((g) => g.dir === (selectedFolder ?? folderGroups[0]?.dir))?.tracks ?? []
                  }
                  emptyText="Select a folder to inspect its tracks."
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
