import React, { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { AnimatePresence, motion } from "framer-motion";
import { usePlayerStore } from "../store/usePlayerStore";
import { formatTime } from "../lib/utils";
import { M3ESwitch } from "./m3e/M3ESwitch";
import { Icon } from "./Icon";

interface CoverCandidate {
  title: string;
  artist: string;
  album: string;
  source: string;
  previewUrl: string;
  fullUrl: string;
  durationMs: number;
}

interface CoverPickerModalProps {
  trackId: number | null;
  onClose: () => void;
}

export const CoverPickerModal: React.FC<CoverPickerModalProps> = ({ trackId, onClose }) => {
  const { tracks, showToast, loadLibrary } = usePlayerStore();
  const track = tracks.find((t) => t.id === trackId) ?? null;

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<CoverCandidate[]>([]);
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState<string | null>(null);
  const [embedFile, setEmbedFile] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runSearch = async (q: string) => {
    if (!track || !q.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const cands = await invoke<CoverCandidate[]>("search_official_covers", {
        query: q.trim(),
        artistHint: track.artist,
        durationMs: track.durationMs,
      });
      setResults(cands);
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!track) return;
    setResults([]);
    setError(null);
    void invoke<string>("get_core_title", { trackId: track.id })
      .then((core) => {
        const q = core || track.title;
        setQuery(q);
        void runSearch(q);
      })
      .catch(() => {
        setQuery(track.title);
        void runSearch(track.title);
      });
  }, [track?.id]);

  const applyCover = async (c: CoverCandidate) => {
    if (!track) return;
    setApplying(c.fullUrl);
    try {
      await invoke("apply_official_cover", {
        trackId: track.id,
        url: c.fullUrl,
        embedIntoFile: embedFile,
      });
      await loadLibrary();
      showToast(embedFile ? `Embedded official cover (${c.source})` : `Applied official cover (${c.source})`);
      onClose();
    } catch (e) {
      showToast(String(e));
    } finally {
      setApplying(null);
    }
  };

  return (
    <AnimatePresence>
      {track && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 z-[78] bg-black/55 backdrop-blur-sm flex items-center justify-center p-5"
        >
          <motion.div
            initial={{ scale: 0.94, y: 18, opacity: 0 }}
            animate={{ scale: 1, y: 0, opacity: 1 }}
            exit={{ scale: 0.96, y: 10, opacity: 0 }}
            transition={{ type: "spring", stiffness: 380, damping: 32 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl rounded-[30px] p-6 bg-[var(--md-sys-color-surface-container-high)] border border-[var(--md-sys-color-outline-variant)]/20 shadow-2xl flex flex-col gap-4 max-h-[85vh]"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="font-display-expressive text-[24px] text-[var(--md-sys-color-on-surface)]">
                  Fetch Official Cover
                </h2>
                <p className="text-[12px] text-[var(--md-sys-color-on-surface-variant)] truncate">
                  {track.title} · {track.artist}
                </p>
              </div>
              <button
                onClick={onClose}
                className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-[var(--md-sys-color-on-surface)]/10 cursor-pointer"
              >
                <Icon name="rounded_close" className="w-5 h-5" />
              </button>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && void runSearch(query)}
                placeholder="Clean song title…"
                className="flex-1 h-10 px-4 rounded-full text-[13px] bg-[var(--md-sys-color-surface-container-highest)] text-[var(--md-sys-color-on-surface)] outline-none"
              />
              <button
                onClick={() => void runSearch(query)}
                disabled={loading}
                className="h-10 px-5 rounded-full text-[13px] font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] cursor-pointer disabled:opacity-60"
              >
                {loading ? "Searching…" : "Search"}
              </button>
            </div>

            <div className="flex items-center justify-between px-1">
              <span className="text-[12px] text-[var(--md-sys-color-on-surface-variant)]">
                Also embed cover into audio file tags (lofty)
              </span>
              <M3ESwitch checked={embedFile} onChange={setEmbedFile} ariaLabel="Embed cover into file" />
            </div>

            {error && (
              <div className="p-3 rounded-2xl text-[12px] bg-[var(--md-sys-color-error-container)]/40 text-[var(--md-sys-color-error)]">
                {error}
              </div>
            )}

            <div className="flex-1 overflow-y-auto no-scrollbar grid grid-cols-2 sm:grid-cols-3 gap-3 pr-0.5">
              {loading ? (
                <div className="col-span-full py-12 flex flex-col items-center gap-2 text-[13px] opacity-70">
                  <span className="w-6 h-6 border-2 border-[var(--md-sys-color-primary)] border-t-transparent rounded-full animate-spin" />
                  Searching iTunes IN, iTunes US, Deezer, Saavn &amp; CAA…
                </div>
              ) : results.length === 0 ? (
                <div className="col-span-full py-10 text-center text-[13px] opacity-65">
                  No official square covers found — try shortening the title above.
                </div>
              ) : (
                results.map((c, idx) => (
                  <button
                    key={`${c.fullUrl}-${idx}`}
                    disabled={applying != null}
                    onClick={() => void applyCover(c)}
                    className="rounded-[22px] p-2.5 bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-primary-container)] text-left flex flex-col gap-2 cursor-pointer transition-all active:scale-[0.97] group"
                  >
                    <div className="relative w-full aspect-square rounded-[16px] overflow-hidden bg-[var(--md-sys-color-surface-container-highest)]">
                      <img src={c.previewUrl} alt="" className="w-full h-full object-cover" />
                      <span className="absolute top-2 right-2 px-2 py-0.5 rounded-full text-[9.5px] font-bold bg-black/55 text-white backdrop-blur-sm">
                        {c.source}
                      </span>
                      {applying === c.fullUrl && (
                        <div className="absolute inset-0 bg-black/55 flex items-center justify-center">
                          <span className="w-6 h-6 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 px-0.5">
                      <div className="text-[12px] font-bold truncate">{c.title}</div>
                      <div className="text-[10.5px] opacity-70 truncate">
                        {c.artist} · {formatTime(c.durationMs)}
                      </div>
                    </div>
                  </button>
                ))
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
