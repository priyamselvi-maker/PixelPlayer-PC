import React, { useEffect, useMemo, useRef } from "react";
import { usePlayerStore } from "../store/usePlayerStore";
import { getGenreColors, getGenreTypeStyle } from "../lib/genreColors";
import { Artwork } from "./Artwork";
import { Icon } from "./Icon";
import { VirtualizedTrackList } from "./VirtualizedTrackList";

export const SearchView: React.FC = () => {
  const inputRef = useRef<HTMLInputElement>(null);
  const {
    tracks,
    searchQuery,
    setSearchQuery,
    themeMode,
    setRoute,
    setLibraryTab,
    setDetailView,
    playTrack,
  } = usePlayerStore();

  const isDark = themeMode !== "light";

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const genres = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of tracks) {
      const g = t.genre.trim() || "Unknown";
      map.set(g, (map.get(g) ?? 0) + 1);
    }
    return Array.from(map.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count);
  }, [tracks]);

  const q = searchQuery.trim().toLowerCase();

  const matchedTracks = useMemo(() => {
    if (!q) return [];
    return tracks.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.artist.toLowerCase().includes(q) ||
        t.album.toLowerCase().includes(q) ||
        t.genre.toLowerCase().includes(q),
    );
  }, [tracks, q]);

  const matchedAlbums = useMemo(() => {
    if (!q) return [];
    const map = new Map<string, { album: string; artist: string; artHash: string | null; firstId: number; ids: number[] }>();
    for (const t of tracks) {
      if (!t.album.toLowerCase().includes(q) && !t.artist.toLowerCase().includes(q)) continue;
      const key = `${t.album}::${t.albumArtist || t.artist}`;
      const existing = map.get(key);
      if (existing) existing.ids.push(t.id);
      else map.set(key, { album: t.album, artist: t.albumArtist || t.artist, artHash: t.artHash, firstId: t.id, ids: [t.id] });
    }
    return Array.from(map.values()).slice(0, 6);
  }, [tracks, q]);

  const matchedArtists = useMemo(() => {
    if (!q) return [];
    const map = new Map<string, { artist: string; count: number; artHash: string | null }>();
    for (const t of tracks) {
      if (!t.artist.toLowerCase().includes(q)) continue;
      const existing = map.get(t.artist);
      if (existing) existing.count++;
      else map.set(t.artist, { artist: t.artist, count: 1, artHash: t.artHash });
    }
    return Array.from(map.values()).slice(0, 6);
  }, [tracks, q]);

  const openGenre = (genre: string) => {
    setLibraryTab("genres");
    setDetailView({ kind: "genre", genre });
    setRoute("library");
  };

  return (
    <div className="h-full flex flex-col px-7 pt-6 pb-2 overflow-hidden">
      {/* Top-left anchored full-pill Search input (zero top-center notch collision) */}
      <div className="shrink-0 mb-6 max-w-xl">
        <div className="relative flex items-center">
          <Icon
            name="rounded_search"
            className="w-5 h-5 absolute left-4 text-[var(--md-sys-color-on-surface-variant)] pointer-events-none"
          />
          <input
            ref={inputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search…"
            className="w-full h-12 pl-12 pr-10 rounded-full text-[15px] bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface)] placeholder:text-[var(--md-sys-color-on-surface-variant)]/75 outline-none focus:ring-2 focus:ring-[var(--md-sys-color-primary)]/50 m3-surface-transition"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery("")}
              className="absolute right-3.5 text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)] cursor-pointer"
            >
              <Icon name="rounded_close" className="w-5 h-5" />
            </button>
          )}
        </div>
      </div>

      {!q ? (
        <div className="flex-1 overflow-y-auto no-scrollbar pr-1 pb-32">
          <h2 className="font-display-expressive text-[24px] text-[var(--md-sys-color-on-surface)] mb-4">
            Browse by genre
          </h2>
          {genres.length === 0 ? (
            <p className="text-[13px] text-[var(--md-sys-color-on-surface-variant)]">
              Add a music folder in Library → Folders to browse genres here.
            </p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-3.5">
              {genres.map((g) => {
                const colors = getGenreColors(g.name, isDark);
                const typeStyle = getGenreTypeStyle(g.name);
                return (
                  <button
                    key={g.name}
                    onClick={() => openGenre(g.name)}
                    style={{ backgroundColor: colors.container, color: colors.onContainer }}
                    className="relative h-32 rounded-[24px] p-4 flex flex-col justify-between text-left overflow-hidden cursor-pointer hover:brightness-108 active:scale-[0.96] transition-all group shadow-sm"
                  >
                    <span
                      className="font-genre font-bold leading-[0.95] line-clamp-2 z-10 pr-4"
                      style={{
                        fontVariationSettings: typeStyle.fontVariationSettings,
                        fontSize: typeStyle.fontSize,
                      }}
                    >
                      {g.name}
                    </span>
                    <span className="text-[11px] font-semibold opacity-75 z-10">
                      {g.count} {g.count === 1 ? "track" : "tracks"}
                    </span>
                    <Icon
                      name="rounded_music_note"
                      className="w-20 h-20 absolute -right-2 -bottom-2 opacity-14 group-hover:scale-110 group-hover:-rotate-6 transition-transform pointer-events-none"
                    />
                  </button>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="flex-1 flex flex-col min-h-0 overflow-hidden gap-4 pb-28">
          {(matchedAlbums.length > 0 || matchedArtists.length > 0) && (
            <div className="shrink-0 flex flex-wrap gap-5">
              {matchedArtists.length > 0 && (
                <div>
                  <h3 className="text-[11.5px] font-bold uppercase tracking-wider text-[var(--md-sys-color-primary)] mb-2">
                    Artists
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    {matchedArtists.map((a) => (
                      <button
                        key={a.artist}
                        onClick={() => {
                          setLibraryTab("artists");
                          setDetailView({ kind: "artist", artist: a.artist });
                          setRoute("library");
                        }}
                        className="flex items-center gap-2 pr-3.5 pl-1.5 py-1 rounded-full bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-surface-container-high)] cursor-pointer transition-colors"
                      >
                        <Artwork artHash={a.artHash} className="w-7 h-7 rounded-full" />
                        <span className="text-[12.5px] font-semibold">{a.artist}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {matchedAlbums.length > 0 && (
                <div className="flex-1 min-w-[240px]">
                  <h3 className="text-[11.5px] font-bold uppercase tracking-wider text-[var(--md-sys-color-primary)] mb-2">
                    Albums
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    {matchedAlbums.map((alb) => (
                      <button
                        key={`${alb.album}::${alb.artist}`}
                        onClick={() => void playTrack(alb.firstId, alb.ids)}
                        className="flex items-center gap-2.5 pr-3.5 pl-1.5 py-1 rounded-full bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-surface-container-high)] cursor-pointer transition-colors"
                      >
                        <Artwork artHash={alb.artHash} className="w-8 h-8 rounded-full" />
                        <div className="text-left">
                          <div className="text-[12px] font-semibold leading-tight">{alb.album}</div>
                          <div className="text-[10px] opacity-70 leading-tight">{alb.artist}</div>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="flex-1 flex flex-col min-h-0">
            <h3 className="text-[11.5px] font-bold uppercase tracking-wider text-[var(--md-sys-color-primary)] mb-2 shrink-0">
              Songs ({matchedTracks.length})
            </h3>
            <div className="flex-1 min-h-0">
              <VirtualizedTrackList
                scrollKey="search:tracks"
                tracks={matchedTracks}
                emptyText={`No songs match “${searchQuery}”.`}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
