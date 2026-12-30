import React, { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { LyricLine, Track } from "../lib/types";
import { usePlayerStore } from "../store/usePlayerStore";
import { formatTime } from "../lib/utils";
import { Icon } from "./Icon";

interface LyricsStudioProps {
  track: Track;
  onClose: () => void;
}

export const LyricsStudio: React.FC<LyricsStudioProps> = ({ track, onClose }) => {
  const { lyrics, playback, seek, saveLyrics, exportLyricsFile, showToast, prefs } = usePlayerStore();
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);

  const [lines, setLines] = useState<LyricLine[]>(() => {
    if (lyrics?.lines && lyrics.lines.length > 0) return [...lyrics.lines];
    if (lyrics?.plainText) {
      return lyrics.plainText
        .split(/\r?\n/)
        .filter((s) => s.trim().length > 0)
        .map((text, idx) => ({ timeMs: idx * 3000, text: text.trim(), isInstrumental: false }));
    }
    return [{ timeMs: 0, text: "", isInstrumental: false }];
  });
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [offsetMs, setOffsetMs] = useState(lyrics?.offsetMs ?? 0);

  const updateLine = (idx: number, patch: Partial<LyricLine>) => {
    setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, ...patch } : l)));
  };

  const stampCurrent = (idx: number) => {
    updateLine(idx, { timeMs: Math.round(playback.positionMs) });
    if (idx + 1 < lines.length) setSelectedIdx(idx + 1);
  };

  const nudge = (idx: number, deltaMs: number) => {
    setLines((prev) =>
      prev.map((l, i) => (i === idx ? { ...l, timeMs: Math.max(0, l.timeMs + deltaMs) } : l)),
    );
  };

  const move = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= lines.length) return;
    setLines((prev) => {
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return next;
    });
    setSelectedIdx(target);
  };

  const addLine = (isInstrumental = false) => {
    const newLine: LyricLine = {
      timeMs: Math.round(playback.positionMs),
      text: isInstrumental ? "♪ Instrumental ♪" : "",
      isInstrumental,
    };
    setLines((prev) => {
      const next = [...prev];
      next.splice(selectedIdx + 1, 0, newLine);
      return next;
    });
    setSelectedIdx((i) => Math.min(lines.length, i + 1));
  };

  const removeLine = (idx: number) => {
    if (lines.length <= 1) return;
    setLines((prev) => prev.filter((_, i) => i !== idx));
    setSelectedIdx((i) => Math.max(0, Math.min(i, lines.length - 2)));
  };

  const handleSave = async () => {
    const sorted = [...lines].sort((a, b) => a.timeMs - b.timeMs);
    await saveLyrics(track.id, sorted, offsetMs);
    showToast("Saved synced lyrics to library");
    onClose();
  };

  const performExport = async () => {
    const sorted = [...lines].sort((a, b) => a.timeMs - b.timeMs);
    const savedPath = await exportLyricsFile(track.id, sorted);
    setConfirmOverwrite(false);
    if (savedPath) showToast(`Wrote ${savedPath.split("\\").pop()}`);
  };

  const handleExportLrc = async () => {
    if (prefs.lyricsPrefs.confirmOverwriteLrc) {
      const exists = await invoke<boolean>("has_sidecar_lrc", { trackId: track.id }).catch(() => false);
      if (exists) {
        setConfirmOverwrite(true);
        return;
      }
    }
    await performExport();
  };

  return (
    <div className="h-full flex flex-col min-h-0 overflow-hidden">
      {/* Studio header */}
      <div className="flex items-center justify-between gap-2 pb-2.5 mb-2 border-b border-[var(--md-sys-color-outline-variant)]/20 shrink-0">
        <div>
          <h3 className="text-[14px] font-bold text-[var(--md-sys-color-on-surface)]">
            Lyrics Studio
          </h3>
          <p className="text-[10px] text-[var(--md-sys-color-on-surface-variant)]">
            Now: <span className="tabular-nums font-mono">{formatTime(playback.positionMs)}</span> · Global offset:{" "}
            <span className="tabular-nums font-mono">{offsetMs >= 0 ? `+${offsetMs}` : offsetMs}ms</span>
          </p>
        </div>
        <button
          onClick={onClose}
          className="h-7 px-2.5 rounded-full text-[11px] bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)] cursor-pointer"
        >
          Done
        </button>
      </div>

      {/* Studio action strip */}
      <div className="flex flex-wrap items-center gap-1.5 mb-2.5 shrink-0">
        <button
          onClick={() => stampCurrent(selectedIdx)}
          className="h-7 px-3 rounded-full text-[11px] font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] cursor-pointer"
        >
          Tap Stamp Line #{selectedIdx + 1}
        </button>
        <button
          onClick={() => addLine(false)}
          className="h-7 px-2.5 rounded-full text-[11px] bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface)] cursor-pointer"
        >
          + Line
        </button>
        <button
          onClick={() => addLine(true)}
          className="h-7 px-2.5 rounded-full text-[11px] bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface)] cursor-pointer"
        >
          + Break ♪
        </button>
        <button
          onClick={() => setOffsetMs((o) => o - 100)}
          className="h-7 px-2 rounded-full text-[10px] bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface-variant)] cursor-pointer ml-auto"
          title="Shift all lyrics 100ms earlier"
        >
          -100ms
        </button>
        <button
          onClick={() => setOffsetMs((o) => o + 100)}
          className="h-7 px-2 rounded-full text-[10px] bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface-variant)] cursor-pointer"
          title="Shift all lyrics 100ms later"
        >
          +100ms
        </button>
      </div>

      {/* Line editor rows */}
      <div className="flex-1 overflow-y-auto flex flex-col gap-1 pr-1 min-h-0">
        {lines.map((l, idx) => {
          const selected = idx === selectedIdx;
          return (
            <div
              key={idx}
              onClick={() => setSelectedIdx(idx)}
              className={`flex items-center gap-1.5 p-1.5 rounded-[12px] transition-colors ${
                selected
                  ? "bg-[var(--md-sys-color-primary-container)]/65 ring-1 ring-[var(--md-sys-color-primary)]/40"
                  : "bg-[var(--md-sys-color-surface-container)]/75"
              }`}
            >
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  void seek(l.timeMs);
                }}
                className="text-[10px] font-mono tabular-nums px-1.5 py-1 rounded-md bg-[var(--md-sys-color-surface-container-highest)] text-[var(--md-sys-color-primary)] shrink-0 cursor-pointer"
                title="Preview from this timestamp"
              >
                {formatTime(l.timeMs)}
              </button>

              <button
                onClick={(e) => {
                  e.stopPropagation();
                  nudge(idx, -100);
                }}
                className="text-[10px] px-1 text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)] cursor-pointer"
                title="-100ms"
              >
                −
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  nudge(idx, 100);
                }}
                className="text-[10px] px-1 text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)] cursor-pointer"
                title="+100ms"
              >
                +
              </button>

              <input
                type="text"
                value={l.text}
                onChange={(e) => updateLine(idx, { text: e.target.value, isInstrumental: e.target.value.includes("♪") })}
                placeholder="Lyric line…"
                className="flex-1 min-w-0 bg-transparent text-[12px] text-[var(--md-sys-color-on-surface)] outline-none"
              />

              <button
                onClick={(e) => {
                  e.stopPropagation();
                  move(idx, -1);
                }}
                className="text-[10px] px-1 opacity-60 hover:opacity-100 cursor-pointer"
                title="Move up"
              >
                ↑
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  move(idx, 1);
                }}
                className="text-[10px] px-1 opacity-60 hover:opacity-100 cursor-pointer"
                title="Move down"
              >
                ↓
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  removeLine(idx);
                }}
                className="w-5 h-5 flex items-center justify-center opacity-60 hover:opacity-100 hover:text-[var(--md-sys-color-error)] cursor-pointer"
                title="Delete line"
              >
                <Icon name="rounded_close" className="w-3 h-3" />
              </button>
            </div>
          );
        })}
      </div>

      {/* Save / Export bar */}
      {confirmOverwrite ? (
        <div className="pt-2.5 mt-2 border-t border-[var(--md-sys-color-outline-variant)]/20 flex items-center justify-between gap-2 shrink-0 text-[11px]">
          <span className="text-[var(--md-sys-color-error)] font-medium">Overwrite existing .lrc file?</span>
          <div className="flex gap-1.5">
            <button
              onClick={() => setConfirmOverwrite(false)}
              className="h-8 px-3 rounded-full bg-[var(--md-sys-color-surface-container-high)] cursor-pointer"
            >
              Cancel
            </button>
            <button
              onClick={() => void performExport()}
              className="h-8 px-3.5 rounded-full font-semibold bg-[var(--md-sys-color-error)] text-[var(--md-sys-color-on-error)] cursor-pointer"
            >
              Overwrite
            </button>
          </div>
        </div>
      ) : (
        <div className="pt-2.5 mt-2 border-t border-[var(--md-sys-color-outline-variant)]/20 flex items-center gap-2 shrink-0">
          <button
            onClick={() => void handleSave()}
            className="flex-1 h-9 rounded-full text-[12px] font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] hover:brightness-110 cursor-pointer"
          >
            Save Lyrics
          </button>
          <button
            onClick={() => void handleExportLrc()}
            className="h-9 px-4 rounded-full text-[12px] font-medium bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container-highest)] cursor-pointer"
          >
            Export .lrc
          </button>
        </div>
      )}
    </div>
  );
};
